import { createPerchedParrot } from './perchedParrot.js';
import { createScenicFootprints } from '../../web/scenicFootprints.ts';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createCampEnvironment, createRearBackdropGeometry, CAMP_PALETTE } from './environment360.js';
import { createCameraSafety } from './cameraSafety.js';
import { createExpandedMeadow, MEADOW_RADIUS } from './meadowExtension.js';
import { addSceneDog } from '../../web/sceneDog.ts';
import '../../web/sceneDogChat.css';
import { sceneZoom } from '../../web/scenePinch.ts';
import { createEmbeddedSceneBridge } from '../../web/embeddedSceneBridge.ts';
import { sceneLook } from '../../web/sceneLook.ts';
import { createScreenWatch } from '../../web/screenWatch.ts';
import { createScenicJournal } from '../../web/scenicJournal.ts';
import { SHADOW_STAGE_POSITION, disposeShadowStage, loadShadowStage } from '../../web/forestShadowStage.ts';
import { clearOfBoxes, createCompanionTravel } from '../../web/companionTravel.ts';
import { createGroundSampler, pickWalkTarget } from '../../web/sceneNavigation.ts';
import { campSignPosition, createForestCampSign } from '../../web/forestCampSign.ts';

const stage=document.querySelector('#stage');
const status=document.querySelector('#status');
const fallback=document.querySelector('#fallback');
const motionButton=document.querySelector('#motion');
const backgroundButton=document.querySelector('#background');
const wireButton=document.querySelector('#wireframe');
const qualityButton=document.querySelector('#quality');
const preference=matchMedia('(prefers-reduced-motion: reduce)');
const listeners=new AbortController();
const time={value:0};
const scene=new THREE.Scene();scene.background=new THREE.Color(CAMP_PALETTE.sky);scene.fog=new THREE.Fog(CAMP_PALETTE.haze,43,100);
const camera=new THREE.PerspectiveCamera(32.27,16/9,.10,700);
const states={
  main:{position:[0,3.4,24],target:[-.6,1.15,-4],fov:32.27},
  side:{position:[-28,3.4,-4],target:[-.6,1.15,-4],fov:32.27},
  tent:{position:[2,3.8,10],target:[8.8,1.8,-4],fov:28},
  fire:{position:[3.1,1.9,5.3],target:[.15,.55,.6],fov:24},
  rear:{position:[-.6,3.4,-32],target:[-.6,1.15,-4],fov:32.27},
  right:{position:[27,3.4,-4],target:[-.6,1.15,-4],fov:32.27},
  dog:{position:[4.3,2.4,7.6],target:[2.6,1.0,1.8],fov:32.27},
};
let renderer,controls,model,resizeObserver,safety,frameId=null;
let dog=null;
let screenWatch,shadowCabinet,journal;
let campSign,campSignLit=false,parrot;
let dogTravel,walkHit,approachFire;
const fireTargets=[],flames=[],embers=[],propRoots=[];
const propNotice=document.createElement('p');
propNotice.className='forest-loading';
Object.assign(propNotice.style,{top:'22%',fontSize:'14px',color:'#32412e'});
propNotice.setAttribute('role','status');propNotice.hidden=true;stage.append(propNotice);
let noticeTimer;
function hidePropNotice(){clearTimeout(noticeTimer);propNotice.hidden=true;}
const hearth=new THREE.Vector3(.15,.24,.6);
let fireLit=false,fireLevel=0,warming=false;
function changeFire(lit){
  if(!ambientActive||screenWatch?.active||lit===fireLit)return;
  fireLit=lit;
  if(lit)warming=approachFire?.()??false;
  else if(warming){dogTravel?.stop();warming=false;}
  stage.dataset.campfire=lit?'lit':'off';request();
}
function updateFire(dt){
  const goal=Number(fireLit);
  if(goal===fireLevel)return;
  const step=preference.matches?1:dt/(fireLit?1.5:.65);
  fireLevel+=Math.sign(goal-fireLevel)*Math.min(Math.abs(goal-fireLevel),step);
  for(const flame of flames){
    flame.visible=fireLevel>0;
    flame.material.opacity=.65*fireLevel;
    flame.scale.y=Math.max(.001,fireLevel);
    flame.position.y=hearth.y*(1-flame.scale.y);
  }
  for(const ember of embers)ember.visible=fireLevel>.18;
  flameLight.intensity=7*fireLevel;
}
let ambientActive=true;
let following=false;
const entryRotation=new THREE.Quaternion();
let zoomScale=1;
let orbitX=0,orbitY=0,lastOrbitAt=-Infinity;
const lookRotation=new THREE.Euler(0,0,0,'YXZ');
const footprints=createScenicFootprints(scene,stage,()=>dog?.root,request);
const sceneBridge=createEmbeddedSceneBridge({camera,character:()=>dog?.root,height:1.9,
  zoom(ratio){
    if(screenWatch?.active)return;
    zoomScale=sceneZoom(zoomScale,ratio);
    camera.fov=(camera.aspect<1?70:54)*zoomScale;
    camera.updateProjectionMatrix();request();
  },
  touch(ray){if(!dog?.touch(ray))return false;dogTravel?.stop();return true;},
  groundTap(ray){const point=walkHit?.(ray);if(point&&dogTravel.goTo(point)){warming=false;request();}},
  chat:mood=>dog?.setChatMood(mood),
  screenHost:stage,
  screenTap(ray){
    if(!screenWatch?.active&&parrot?.pick(ray)){request();return true;}
    if(!screenWatch?.active&&campSign?.pick(ray)){sceneBridge.campSignTap();return true;}
    if(campSignLit){sceneBridge.dismissCampSign();return true;}
    if(journal?.tap(ray)){orbitX=orbitY=0;lastOrbitAt=-Infinity;request();return true;}
    if(screenWatch?.active)return true;
    const hit=ray.intersectObjects(propRoots,true)[0];
    if(hit){
      let root=hit.object;
      while(root.parent&&!root.userData.forestActivity)root=root.parent;
      if(root.userData.forestActivity){
        hidePropNotice();
        sceneBridge.openForestActivity(root.userData.forestActivity);
        return true;
      }
    }
    const fireHit=ray.intersectObjects(fireTargets,false).find(hit=>hit.object.visible);
    if(fireHit){
      const point=fireHit.point.clone().project(camera);
      sceneBridge.campfirePrompt(fireLit,(point.x+1)/2,(1-point.y)/2);
      return true;
    }
    const prop=screenWatch?.pick(ray);
    if(!prop||!screenWatch.open(prop))return footprints.tap(ray,propRoots);
    orbitX=orbitY=0;lastOrbitAt=-Infinity;request();return true;
  },
  captureFootprint:footprints.captureLunarFootprint,setMarkers:footprints.setLunarGroundMarkers,
  setCampfire:changeFire,
  setFollowing(enabled){
    if(following===enabled)return;
    following=enabled;
    orbitX=orbitY=0;lastOrbitAt=-Infinity;
    if(enabled)camera.quaternion.copy(entryRotation);
    request();
  },
  closeDiary(){if(following)journal?.leave();else journal?.closeDiary();request();},
  lightCampSign(value){campSignLit=value;campSign?.setLit(value);request();},
  leaveScreen(){if(journal?.leave()||screenWatch?.leave())request();},
  rotate(dx,dy){if(screenWatch?.active)return;orbitX+=dx;orbitY+=dy;lastOrbitAt=performance.now();request();},
  reset(){if(screenWatch?.active){if(journal?.leave()||screenWatch.leave())request();return;}zoomScale=1;orbitX=orbitY=0;lastOrbitAt=-Infinity;view('companion');},
  greet(){dog?.greet();request();},active(value){ambientActive=value;if(value){lastAt=null;request();}else{orbitX=orbitY=0;lastOrbitAt=-Infinity;if(frameId!==null)cancelAnimationFrame(frameId);frameId=null;}}
});
if(sceneBridge.embedded){screenWatch=createScreenWatch(stage,camera,preference);states.companion={position:[3.7,2.3,7.2],target:[2.75,1.12,1.8],fov:40};document.querySelector('.forest-controls')?.setAttribute('hidden','');}
let ready=false,disposed=false,moving=!preference.matches,chosenMotion=false,background=true,wireframe=false;
let activeView='main',lastAt=null,lastDraw=-Infinity,dirty=true;
let fineQuality=true;
let measureStart=null,measureFrames=0;
const ownedMaterials=new Set(),geometries=new Set(),textures=new Set();
const backdrops=[],heroMeshes=[];
const environment=createCampEnvironment(scene,geometries,ownedMaterials);backdrops.push(environment.extension);
const embedded=sceneBridge.embedded;
const turfMeshes=[];
const turfCameraPosition=new THREE.Vector3(Infinity,Infinity,Infinity);
let turfQuality, turfMoving;
let sourceTerrain=null,sourceRiver=null,meadow;
const bridgePlanks=[],bridgeRails=[],shoreRocks=[];
const treeTrunks=new Map();
let turfFineGeometry=null,turfDistanceGeometry=null,turfFineMaterial=null,turfDistanceMaterial=null;
const wireMaterial=new THREE.MeshBasicMaterial({color:'#395c70',wireframe:true});ownedMaterials.add(wireMaterial);

async function addContinuousTurf(patch,binary,atlas){
  if(disposed)return;
  const header=new DataView(binary);const magic=new TextDecoder().decode(new Uint8Array(binary,0,4));
  const packed=magic==='TRF2';
  if(!packed&&(magic!=='TURF'||header.getUint32(4,true)!==1||header.getUint32(12,true)!==6))throw new Error('Invalid turf layout');
  let count=packed?0:header.getUint32(8,true);if(!packed&&binary.byteLength!==16+count*24)throw new Error('Incomplete turf data');
  patch.scene.updateMatrixWorld(true);const pieces=[];
  patch.scene.traverse(object=>{
    if(!object.isMesh)return;
    const geometry=object.geometry.clone().applyMatrix4(object.matrixWorld);
    const pos=geometry.attributes.position;const colors=new Float32Array(pos.count*3);
    for(let i=0;i<pos.count;i++){
      const shade=.73+.27*THREE.MathUtils.smoothstep(pos.getY(i),0,.25);
      colors[i*3]=object.material.color.r*shade;colors[i*3+1]=object.material.color.g*shade;colors[i*3+2]=object.material.color.b*shade;
    }
    geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));pieces.push(geometry);
  });
  const geometry=mergeGeometries(pieces,false);pieces.forEach(g=>g.dispose());geometries.add(geometry);
  const material=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.87,metalness:0,side:THREE.DoubleSide});ownedMaterials.add(material);
  // Distant tufts use cards made from a render of the original blades.
  atlas.colorSpace=THREE.SRGBColorSpace;atlas.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());
  const cards=[];
  const cardCount=embedded?2:3;
  for(let i=0;i<cardCount;i++)cards.push(new THREE.PlaneGeometry(.65,.42).translate(0,.18,0).rotateY(i*Math.PI/cardCount));
  const distantGeometry=mergeGeometries(cards,false);cards.forEach(g=>g.dispose());geometries.add(distantGeometry);
  const distantMaterial=new THREE.MeshBasicMaterial({map:atlas,color:'#c9e0ba',side:THREE.DoubleSide,alphaTest:.20,alphaToCoverage:!embedded,toneMapped:false});ownedMaterials.add(distantMaterial);
  turfFineGeometry=geometry;turfDistanceGeometry=distantGeometry;turfFineMaterial=material;turfDistanceMaterial=distantMaterial;
  const data=new Float32Array(binary,packed?0:16);const buckets=new Map();
  const chunkSize=embedded?6:8;
  let sliceStart=performance.now();
  const nextSlice=async()=>{
    await new Promise(resolve=>requestAnimationFrame(resolve));
    sliceStart=performance.now();
  };
  if(packed){
    let offset=8;
    for(let chunk=0;chunk<header.getUint32(4,true);chunk++){
      const x=header.getInt32(offset,true),z=header.getInt32(offset+4,true),length=header.getUint32(offset+8,true);
      offset+=12;
      buckets.set(x+','+z,{start:offset/4,length});
      offset+=length*24;count+=length;
    }
    if(offset!==binary.byteLength)throw new Error('Incomplete mobile turf data');
  }else for(let i=0;i<count;i++){
    if(i%2048===0&&performance.now()-sliceStart>=5){await nextSlice();if(disposed)return;}
    const x=data[i*6],y=data[i*6+1];const key=`${Math.floor(x/chunkSize)},${Math.floor(y/chunkSize)}`;
    if(!buckets.has(key))buckets.set(key,[]);buckets.get(key).push(i);
  }
  const position=new THREE.Vector3(),scale=new THREE.Vector3(),rotation=new THREE.Quaternion(),matrix=new THREE.Matrix4(),up=new THREE.Vector3(0,1,0);
  for(const [key,records] of buckets){
    if(performance.now()-sliceStart>=5){request();await nextSlice();if(disposed)return;}
    // Keep a spread of tufts across each patch when a lower tier draws fewer instances.
    const order=records;
    const object=new THREE.InstancedMesh(geometry,material,order.length);object.name=`Continuous turf | ${key}`;
    object.userData.turfCount=order.length;
    for(let i=0;i<order.length;i++){
      const n=packed?order.start+i*6:order[i]*6;position.set(data[n],data[n+2],-data[n+1]);rotation.setFromAxisAngle(up,data[n+3]);scale.set(data[n+4],data[n+5],data[n+4]);
      if(Math.hypot(position.x-2.6,position.z-1.8)<1.1)scale.y*=.22;
      matrix.compose(position,rotation,scale);object.setMatrixAt(i,matrix);
    }
    object.instanceMatrix.needsUpdate=true;object.computeBoundingSphere();object.boundingSphere.radius+=.5;object.castShadow=false;object.receiveShadow=true;scene.add(object);turfMeshes.push(object);
  }
  if(sourceTerrain&&sourceRiver){
    scene.remove(environment.ground);
    meadow=createExpandedMeadow({scene,terrain:sourceTerrain,water:sourceRiver,grassAssets:{geometry,distantGeometry,material,distantMaterial},geometries,materials:ownedMaterials,textures,compact:embedded});
    if(embedded)safety.setGroundHeight(meadow.height);
    turfMeshes.push(...meadow.grassMeshes);stage.dataset.meadowExtension=JSON.stringify(meadow.stats);
  }
  turfCameraPosition.set(Infinity,Infinity,Infinity);
  stage.dataset.turfPatches=String(count);stage.dataset.turfBlades=String(count*16);stage.dataset.turfChunks=String(buckets.size);
}

function updateTurfLOD(dragging){
  if(turfMoving===dragging&&turfQuality===fineQuality&&turfCameraPosition.distanceToSquared(camera.position)<.01)return;
  turfCameraPosition.copy(camera.position);turfMoving=dragging;turfQuality=fineQuality;
  const radius=embedded?4.1:fineQuality?10:6;
  for(const object of turfMeshes){
    const assets=object.userData.meadowAssets;
    const distance=camera.position.distanceToSquared(object.boundingSphere.center);
    const detailed=!dragging&&distance<radius*radius;
    object.geometry=detailed?(assets?.geometry??turfFineGeometry):(assets?.distantGeometry??turfDistanceGeometry);
    object.material=detailed?(assets?.material??turfFineMaterial):(assets?.distantMaterial??turfDistanceMaterial);
    object.receiveShadow=detailed;
    if(embedded&&object.userData.turfCount){
      const density=detailed?.58:distance<100?.76:distance<441?.53:distance<1521?.29:.13;
      object.count=Math.ceil(object.userData.turfCount*density);
    }
  }
}

function listen(target,type,fn){target.addEventListener(type,fn,{signal:listeners.signal});}
function updateStatus(){if(ready)status.textContent=wireframe?'中景线框 · 拖动可查看真实网格':`${background?'原版远景 · 360°延展＋真实3D中景':'只显示真实3D模型'} · ${moving?'轻柔动态':'静态画面'}`;}
function request(){dirty=true;if(!disposed&&ambientActive&&!document.hidden&&frameId===null)frameId=requestAnimationFrame(tick);}
function tick(now){
  frameId=null;if(disposed||!ambientActive||document.hidden||!renderer)return;
  if(orbitX||orbitY){
    // The frame bridge sends fractions of the viewport width. Turn at the
    // current safe viewpoint so looking behind never sweeps through scenery.
    const delta=sceneLook(orbitX,orbitY,1);
    lookRotation.setFromQuaternion(camera.quaternion,'YXZ');
    lookRotation.y+=delta.yaw;
    lookRotation.x=THREE.MathUtils.clamp(lookRotation.x+delta.pitch,-Math.PI*.44,Math.PI*.44);
    camera.quaternion.setFromEuler(lookRotation);
    camera.updateMatrixWorld();
    orbitX=orbitY=0;
  }
  const screenDriving=screenWatch?.active;
  const flying=screenWatch?.update(now);
  const turningPages=journal?.update(now);
  const changed=!embedded&&!screenDriving&&controls?.update();
  const constrained=!embedded&&!screenDriving&&safety?.constrain();
  const dragging=sceneBridge.embedded&&now-lastOrbitAt<165;
  const walking=!screenDriving&&dogTravel?.active();
  const animateDog=moving||(preference.matches&&dog?.isActive());
  const fireChanging=fireLevel!==Number(fireLit);
  if(parrot?.moving()||fireChanging||dirty||changed||constrained||flying||turningPages||dragging!==turfMoving||((animateDog||walking)&&ready&&now-lastDraw>1000/30-.8)){
    const elapsed=lastAt===null?0:(now-lastAt)/1000;
    const dt=Math.min(elapsed,.10);
    parrot?.update(dt);
    updateFire(dt);
    if(moving)time.value+=dt;
    if(walking)dogTravel.update(Math.min(elapsed,.24));
    if(dog){dog.update(dt,!screenDriving&&dogTravel?.moving());if(stage.dataset.dogPose!==dog.pose())stage.dataset.dogPose=dog.pose();}
    if(!screenWatch?.active){
      if(following&&dog){
        camera.position.set(0,0,5.4).applyQuaternion(entryRotation).add(dog.root.position);
        camera.position.y+=1;
      }
    }
    updateTurfLOD(dragging);renderer.render(scene,camera);sceneBridge.anchor();
    if(!stage.dataset.assetsReady&&shadowCabinet&&dog&&journal&&campSign&&propRoots.length===2&&stage.dataset.turfPatches)stage.dataset.assetsReady='true';
    campSign?.publish(sceneBridge.campSignAnchor,!screenDriving);
    lastAt=now;lastDraw=now;dirty=false;
    const triangles=String(renderer.info.render.triangles);
    if(stage.dataset.drawnTriangles!==triangles)stage.dataset.drawnTriangles=triangles;
    const calls=String(renderer.info.render.calls);
    if(stage.dataset.drawCalls!==calls)stage.dataset.drawCalls=calls;
    if(dragging&&stage.dataset.orbitTriangles!==triangles)stage.dataset.orbitTriangles=triangles;
    if(ready){
      if(measureStart===null)measureStart=now;
      measureFrames++;
      if(now-measureStart>2000){stage.dataset.previewFps=String(Math.round(measureFrames*1000/(now-measureStart)));stage.dataset.cameraSafety=JSON.stringify(safety.stats());measureStart=now;measureFrames=0;}
    }
  }
  if((parrot?.moving()||fireChanging||animateDog||changed||dragging||flying||turningPages||walking)&&frameId===null)frameId=requestAnimationFrame(tick);
}
function resize(){
  if(!renderer)return;
  const box=stage.getBoundingClientRect();const aspect=Math.max(.1,box.width/Math.max(1,box.height));camera.aspect=aspect;
  const fov=states[activeView].fov;
  camera.fov=sceneBridge.embedded?(aspect<1?70:54)*zoomScale:aspect>=1.65?fov:THREE.MathUtils.radToDeg(2*Math.atan(Math.tan(THREE.MathUtils.degToRad(fov/2))*16/9/aspect));
  screenWatch?.resize();
  const ratio=devicePixelRatio||1;
  camera.updateProjectionMatrix();renderer.setPixelRatio(embedded?Math.min(ratio,1):Math.min(ratio*(fineQuality?1.35:1),fineQuality?2:1.25));renderer.setSize(box.width,box.height,false);request();
  if(ready&&ambientActive&&screenWatch?.active)renderer.render(scene,camera);
}
function view(name){
  safety?.resetPath();
  activeView=name;const state=states[name];camera.position.fromArray(state.position);controls.target.fromArray(state.target);
  if(embedded&&journal&&name==='companion'&&stage.clientWidth<stage.clientHeight)controls.target.x+=.78;
  controls.update();
  if(embedded)safety?.constrain();
  if(embedded&&name==='companion')entryRotation.copy(camera.quaternion);
  document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===name)));resize();
}
function setMotion(next){moving=next;lastAt=null;motionButton.setAttribute('aria-pressed',String(next));motionButton.textContent=next?'轻柔动态':'静态画面';updateStatus();request();}
function metadata(object){for(let node=object;node&&node!==model.parent;node=node.parent){if(node.userData.motion_role||node.userData.component||node.userData.is_distant_backdrop)return node.userData;}return {};}
function shader(object,data){
  const role=data.motion_role;if(!['flame','tree_crown','water'].includes(role))return;
  const bounds=new THREE.Box3().setFromObject(object),size=bounds.getSize(new THREE.Vector3());
  const root=Array.isArray(data.root)?new THREE.Vector3(data.root[0],data.root[2],-data.root[1]):new THREE.Vector3(bounds.min.x,bounds.min.y,bounds.min.z);
  const uniforms={campTime:time,campRoot:{value:root},campHeight:{value:Number(data.tree_height)||Math.max(.05,size.y)},campLow:{value:bounds.min.y},campSpan:{value:Math.max(.05,size.y)},campPhase:{value:Number(data.phase)||0},campInverse:{value:new THREE.Matrix3().setFromMatrix4(object.matrixWorld).invert()}};
  const declaration=`uniform float campTime;uniform vec3 campRoot;uniform float campHeight;uniform float campLow;uniform float campSpan;uniform float campPhase;uniform mat3 campInverse;`;
  const deform=role==='flame'?`float w=pow(clamp((worldPoint.y-campLow)/campSpan,0.,1.),1.5);vec3 offset=vec3(sin(campTime*1.3+campPhase)*.10*w,sin(campTime*1.8+campPhase)*.06*w,cos(campTime*1.1+campPhase)*.05*w);`
    :role==='tree_crown'?`float w=pow(clamp((worldPoint.y-campRoot.y)/campHeight,0.,1.),2.2);vec3 offset=vec3(sin(campTime*.65+campPhase)*.09*w,0.,cos(campTime*.57+campPhase)*.04*w);`
    :`vec3 offset=vec3(0.,sin(worldPoint.x*.9+worldPoint.z*.8+campTime*.4)*.005,0.);`;
  const configure=mat=>{
    mat.onBeforeCompile=program=>{Object.assign(program.uniforms,uniforms);program.vertexShader=program.vertexShader.replace('#include <common>',`#include <common>\n${declaration}`).replace('#include <begin_vertex>',`#include <begin_vertex>\nvec3 worldPoint=(modelMatrix*vec4(transformed,1.)).xyz;${deform}transformed+=campInverse*offset;`);};
    mat.customProgramCacheKey=()=>`camp-natural-motion-${role}`;ownedMaterials.add(mat);return mat;
  };
  if(role==='flame'){
    object.material=configure(new THREE.MeshBasicMaterial({color:'#fff2d8',vertexColors:Boolean(object.geometry.attributes.color),transparent:true,opacity:.65,depthWrite:false,blending:THREE.AdditiveBlending,side:THREE.DoubleSide,toneMapped:false}));object.castShadow=false;object.receiveShadow=false;
  }else{
    const copy=mat=>configure(mat.clone());object.material=Array.isArray(object.material)?object.material.map(copy):copy(object.material);
    if(role==='water'){(Array.isArray(object.material)?object.material:[object.material]).forEach(m=>{m.roughness=.24;m.metalness=.20;});object.castShadow=false;}
  }
  object.geometry.computeBoundingSphere();object.geometry.boundingSphere.radius+=.15;
}

const hemi=new THREE.HemisphereLight('#e8e6dd','#78866b',1.5);scene.add(hemi);
const sun=new THREE.DirectionalLight('#ffe0ad',2.2);sun.position.set(20,22,-18);sun.castShadow=true;sun.shadow.mapSize.setScalar(embedded?1024:4096);sun.shadow.bias=-.00005;sun.shadow.normalBias=.012;
Object.assign(sun.shadow.camera,{near:.1,far:100,left:-27,right:27,top:27,bottom:-27});scene.add(sun);
const key=new THREE.DirectionalLight('#ffead1',1.0);key.position.set(-9,19,2);scene.add(key);
const fill=new THREE.DirectionalLight('#d8e1ed',.7);fill.position.set(5,12,15);scene.add(fill);
const flameLight=new THREE.PointLight('#ffb062',0,5,2);flameLight.position.set(.15,.8,.6);scene.add(flameLight);
const tentLight=new THREE.PointLight('#ffd59b',11,7,2);tentLight.position.set(9.2,1.5,-4.6);scene.add(tentLight);

async function init(){
  try{
    renderer=new THREE.WebGLRenderer({antialias:!embedded,alpha:false,powerPreference:'high-performance'});renderer.outputColorSpace=THREE.SRGBColorSpace;
    renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.02;renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;renderer.shadowMap.autoUpdate=false;
    const canvas=renderer.domElement;canvas.tabIndex=0;canvas.setAttribute('role','img');canvas.setAttribute('aria-label','可拖动环绕和缩放的真实3D森林营地');stage.prepend(canvas);
    controls=new OrbitControls(camera,canvas);controls.enableDamping=true;controls.dampingFactor=.12;controls.enablePan=true;controls.minDistance=4.2;controls.maxDistance=42;controls.minPolarAngle=.30;controls.maxPolarAngle=Math.PI/2-.055;controls.autoRotate=false;
    safety=createCameraSafety(camera,controls);
    controls.addEventListener('change',request);controls.addEventListener('start',request);
    document.querySelectorAll('[data-view]').forEach(b=>listen(b,'click',()=>view(b.dataset.view)));
    listen(motionButton,'click',()=>{chosenMotion=true;setMotion(!moving);});
    const greetButton=document.querySelector('#dog-greet');
    if(greetButton)listen(greetButton,'click',()=>{dog?.talk();request();});
    listen(qualityButton,'click',()=>{fineQuality=!fineQuality;qualityButton.setAttribute('aria-pressed',String(fineQuality));qualityButton.textContent=fineQuality?'画质：精细':'画质：流畅';sun.shadow.mapSize.set(fineQuality?4096:2048,fineQuality?4096:2048);sun.shadow.map?.dispose();sun.shadow.map=null;renderer.shadowMap.needsUpdate=true;resize();});
    listen(backgroundButton,'click',()=>{background=!background;backdrops.forEach(o=>o.visible=background);backgroundButton.setAttribute('aria-pressed',String(background));backgroundButton.textContent=`远景背景：${background?'显示':'隐藏'}`;updateStatus();request();});
    listen(wireButton,'click',()=>{wireframe=!wireframe;heroMeshes.forEach(o=>{if(wireframe){o.userData.normalMaterial=o.material;o.material=wireMaterial;}else o.material=o.userData.normalMaterial;});wireButton.setAttribute('aria-pressed',String(wireframe));wireButton.textContent=`中景线框：${wireframe?'开启':'关闭'}`;updateStatus();request();});
    listen(document,'visibilitychange',()=>{lastAt=null;if(document.hidden){if(frameId!==null)cancelAnimationFrame(frameId);frameId=null;}else request();});
    listen(preference,'change',event=>{if(!chosenMotion)setMotion(!event.matches);});
    resizeObserver=new ResizeObserver(resize);resizeObserver.observe(stage);view('main');setMotion(moving);
    const draco=new DRACOLoader().setDecoderPath('/draco/').setWorkerLimit(2);
    const loader=new GLTFLoader().setDRACOLoader(draco);
    const loadTurf=()=>Promise.all([
      loader.loadAsync(new URL('./turf-patch.glb',import.meta.url).href),
      fetch(embedded?new URL('./turf-mobile.bin',import.meta.url):new URL('./turf-instances.bin',import.meta.url),{signal:listeners.signal,priority:'low'}).then(response=>{
        if(!response.ok)throw new Error(`Turf HTTP ${response.status}`);
        return response.arrayBuffer();
      }),
      new THREE.TextureLoader().loadAsync(new URL('./turf-distance.png',import.meta.url).href).then(atlas=>{
        if(disposed)atlas.dispose();else textures.add(atlas);
        return atlas;
      }),
    ]);

    let entry;
    function releaseEntry(){
      if(!entry)return;
      scene.remove(entry);
      const resources=new Set();
      entry.traverse(mesh=>{
        if(!mesh.isMesh)return;
        resources.add(mesh.geometry);
        for(const material of [].concat(mesh.material)){
          resources.add(material);
          for(const value of Object.values(material))if(value?.isTexture)resources.add(value);
        }
      });
      for(const resource of resources)resource.dispose();
      entry=undefined;
    }
    if(sceneBridge.embedded){
      try{
        entry=(await loader.loadAsync(new URL('./forest-entry.glb',import.meta.url).href)).scene;
        if(disposed){releaseEntry();draco.dispose();return;}
        const backdrop=entry.children.find(node=>node.userData.is_distant_backdrop);
        if(backdrop)entry.add(new THREE.Mesh(createRearBackdropGeometry(),backdrop.material));
        scene.add(entry);view('companion');
        renderer.render(scene,camera);fallback.hidden=true;sceneBridge.ready();
        listeners.signal.addEventListener('abort',releaseEntry,{once:true});
      }catch(error){releaseEntry();console.warn('Camp entry unavailable',error);}
    }
    const gltf=await loader.loadAsync((embedded&&stage.clientWidth<=768?new URL('./forest-camp-mobile.glb',import.meta.url):new URL('./forest-camp-web.glb',import.meta.url)).href,event=>{if(event.total)status.textContent=event.loaded===event.total?'模型已下载，正在准备材质…':`正在载入 3D 营地 · ${Math.round(event.loaded/event.total*100)}%`;}).catch(error=>{draco.dispose();throw error;});
    if(disposed)return;
    model=gltf.scene;scene.add(model);model.updateMatrixWorld(true);
    model.traverse(object=>{
      if(!object.isMesh)return;
      geometries.add(object.geometry);const data=metadata(object);object.castShadow=!object.name.startsWith('Terrain')&&!object.name.startsWith('Grass_v3');object.receiveShadow=true;
      const materials=Array.isArray(object.material)?object.material:[object.material];
      materials.forEach(mat=>{ownedMaterials.add(mat);Object.values(mat).forEach(value=>{if(value?.isTexture){textures.add(value);value.anisotropy=Math.min(16,renderer.capabilities.getMaxAnisotropy());}});});
      if(data.is_distant_backdrop){object.visible=true;backdrops.push(object);object.castShadow=false;object.receiveShadow=false;materials.forEach(mat=>{mat.fog=false;mat.toneMapped=false;mat.side=THREE.DoubleSide;});environment.attachOriginal(object);return;}
      if(object.name.startsWith('Terrain'))sourceTerrain=object;
      if(data.component?.startsWith('07 |')){
        if(/worn[ _]plank/i.test(object.name))bridgePlanks.push(object);
        if(/rail/i.test(object.name))bridgeRails.push(object);
      }
      if(data.component?.startsWith('06 |'))shoreRocks.push(object);
      if(data.motion_role==='tree_crown'&&Array.isArray(data.root)){
        const [x,depth,y]=data.root,z=-depth;
        const radius=data.asset_source?.includes('fir_sapling') ? .22 : .46;
        treeTrunks.set(`${x},${z}`,new THREE.Box3(new THREE.Vector3(x-radius,y,z-radius),new THREE.Vector3(x+radius,y+2,z+radius)));
      }
      if(data.motion_role==='water'){
        sourceRiver=object;
        // Refraction rendered the opaque camp a second time whenever the river was in view.
        if(embedded)for(const material of materials)if(material.isMeshPhysicalMaterial)material.transmission=0;
      }
      safety.add(object,data);
      shader(object,data);
      if(data.component?.startsWith('03 |')){
        fireTargets.push(object);
        if(data.motion_role==='flame'){flames.push(object);object.visible=false;}
        if(/^Ember/i.test(object.name)){embers.push(object);object.visible=false;}
      }
      if(/^(01|02|03) \|/.test(data.component||''))heroMeshes.push(object);
    });
    safety.constrain();renderer.shadowMap.needsUpdate=true;ready=true;fallback.hidden=true;stage.dataset.ready='true';stage.dataset.heroMeshes=String(heroMeshes.length);stage.dataset.backdrops='360';stage.dataset.backdropSource='original';
    if(entry)releaseEntry();
    else if(sceneBridge.embedded){view('companion');sceneBridge.ready();}
    updateStatus();request();
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    if(disposed){draco.dispose();return;}
    try{
      const turf=await loadTurf();
      if(!disposed){await addContinuousTurf(...turf);if(disposed)return;renderer.shadowMap.needsUpdate=true;request();}
    }catch(error){if(!disposed)console.warn('Camp turf unavailable',error);}
    finally{draco.dispose();}
    if(disposed)return;
    if(embedded){
      const {x,z}=campSignPosition;
      const sample=meadow?.height??createGroundSampler(sourceTerrain?[sourceTerrain]:[],30);
      campSign=createForestCampSign(sample(x,z)??0,camera);
      scene.add(campSign.root);
      void new GLTFLoader().loadAsync(new URL('./travel-parrot.glb',import.meta.url).href).then(({scene:bird})=>{
        const perched=createPerchedParrot(bird,text=>{
          clearTimeout(noticeTimer);
          propNotice.textContent=text;propNotice.hidden=false;
          noticeTimer=setTimeout(hidePropNotice,3200);
          if(window.speechSynthesis && window.SpeechSynthesisUtterance){
            const voice=new SpeechSynthesisUtterance(text);
            voice.lang='zh-CN';
            window.speechSynthesis.cancel();
            window.speechSynthesis.speak(voice);
          }
        });
        if(disposed){perched.dispose();return;}
        bird.scale.setScalar(.41);
        bird.position.set(-.34,2.042,.012);
        campSign.root.localToWorld(bird.position);
        bird.rotation.y=campSign.root.rotation.y-.22;
        scene.add(bird);parrot=perched;request();
      }).catch(error=>console.warn('Camp parrot unavailable',error));
      stage.dataset.campfire='off';
      const props=[
        [new URL('./bamboo-chime.glb',import.meta.url),-.98,1.66,'chime'],
        [new URL('./brass-compass.glb',import.meta.url),3.72,-.46,'compass'],
      ];
      await Promise.all(props.map(async ([url,px,pz,activity])=>{
        const model=await new GLTFLoader().loadAsync(url.href).catch(error=>console.warn('Camp prop unavailable',activity,error));
        if(!model)return;
        const root=model.scene;
        root.userData.forestActivity=activity;
        root.traverse(node=>{
          if(!node.isMesh)return;
          const mats=Array.isArray(node.material)?node.material:[node.material];
          if(disposed){node.geometry.dispose();mats.forEach(m=>m.dispose());return;}
          geometries.add(node.geometry);mats.forEach(m=>ownedMaterials.add(m));node.receiveShadow=true;
        });
        if(disposed)return;
        root.position.set(px,sample(px,pz)??0,pz);scene.add(root);root.updateMatrixWorld(true);propRoots.push(root);
      }));
      if(disposed)return;
    }
    try{
      const footRay=new THREE.Raycaster(new THREE.Vector3(2.6,30,1.8),new THREE.Vector3(0,-1,0));
      const floor=footRay.intersectObject(sourceTerrain,false)[0]?.point.y??0;
      dog=await addSceneDog(scene,{position:[2.6,floor+.012,1.8],height:1.9,face:[0,24],signal:listeners.signal,castShadow:false,contactShadow:true,forestActions:true,autoGreet:!sceneBridge.embedded,onWake:()=>{if(!moving&&!preference.matches)setMotion(true);else request();},chat:sceneBridge.embedded?undefined:{host:stage,camera,viewport:canvas,onOpen:()=>view('dog')}});
      if(!sceneBridge.embedded)dog.bindInteraction(canvas,camera);
      if(sceneBridge.embedded&&sourceTerrain){
        const obstacles=[...heroMeshes.filter(o=>!/fringe|guy|seam|flame|peg/i.test(o.name)),...bridgeRails];
        const boxes=obstacles.map(o=>new THREE.Box3().setFromObject(o)).filter(box=>!box.isEmpty());
        const plankBoxes=bridgePlanks.map(plank=>new THREE.Box3().setFromObject(plank));
        const deck=plankBoxes.reduce((bounds,plank)=>bounds.union(plank),new THREE.Box3());
        const terrain=meadow?[sourceTerrain,meadow.ground]:[sourceTerrain];
        const water=meadow?[sourceRiver,meadow.water]:sourceRiver?[sourceRiver]:[];
        const waterBounds=water.reduce((bounds,mesh)=>bounds.union(new THREE.Box3().setFromObject(mesh)),new THREE.Box3());
        const sampleTerrain=meadow?.height??createGroundSampler(terrain,30);
        const sampleRiver=meadow?undefined:createGroundSampler(water,30);
        boxes.push(...treeTrunks.values());
        const rockBoxes=[];
        for(const rock of shoreRocks){
          const box=new THREE.Box3().setFromObject(rock), center=box.getCenter(new THREE.Vector3());
          if(box.max.y>(sampleTerrain(center.x,center.z)??box.max.y)+.2)rockBoxes.push(box);
        }
        const roots=[...terrain,...bridgePlanks];
        for(const prop of propRoots)boxes.push(new THREE.Box3().setFromObject(prop));
        const targets=[...propRoots,...roots,...obstacles,...shoreRocks,...water];
        const x=5.0,z=.28;
        journal=createScenicJournal({
          theme:'forest',scene,watch:screenWatch,position:new THREE.Vector3(x,sampleTerrain(x,z)??0,z),
          camera:new THREE.Vector3(...states.companion.position),reducedMotion:preference,wake:request,
          onOpen:sceneBridge.openDiary,onCalendarOpen:sceneBridge.openCalendar,onFocus:sceneBridge.workbenchFocus,
        });
        boxes.push(journal.bounds);
        targets.push(journal.root);
        if(campSign){boxes.push(new THREE.Box3().setFromObject(campSign.root));targets.push(campSign.root);}
        const bridgeCenter=(deck.min.x+deck.max.x)/2;
        const bridgeApproach=.35;
        const followsBridge=(x,z)=>Math.abs(x-bridgeCenter)<.52&&z>=deck.min.z-bridgeApproach&&z<=deck.max.z+bridgeApproach;
        // The shoreline rock bounds also cover parts of the deck above them.
        const accepts=(x,z)=>clearOfBoxes(boxes,x,z,.34)&&(followsBridge(x,z)||clearOfBoxes(rockBoxes,x,z,.34));
        const onDeck=(x,z)=>x>=deck.min.x&&x<=deck.max.x&&z>=deck.min.z&&z<=deck.max.z;
        function heightAt(x,z){
          if(onDeck(x,z)){
            // The gaps between individual boards are smaller than a paw.
            const plank=plankBoxes.find(box=>z>=box.min.z-.04&&z<=box.max.z+.04);
            if(plank)return plank.max.y;
          }
          if(meadow&&Math.hypot(x,z)>MEADOW_RADIUS)return undefined;
          const y=sampleTerrain(x,z);
          if(y===undefined)return undefined;
          const river=meadow&&x>=waterBounds.min.x&&x<=waterBounds.max.x&&Math.abs(z-meadow.riverCenter(x))<=1.5
            ?meadow.riverHeight(x):sampleRiver?.(x,z);
          return river!==undefined&&y<=river+.01?undefined:y;
        }
        function waypoints(from,to){
          if(!meadow||deck.isEmpty())return [];
          const startBank=from.y-meadow.riverCenter(from.x),endBank=to.y-meadow.riverCenter(to.x);
          const entry=bank=>new THREE.Vector2(bridgeCenter,bank<0?deck.min.z-bridgeApproach:deck.max.z+bridgeApproach);
          const startingOnDeck=onDeck(from.x,from.y),endingOnDeck=onDeck(to.x,to.y);
          if(startingOnDeck&&endingOnDeck)return [];
          if(endingOnDeck)return [entry(startBank)];
          if(startingOnDeck)return [entry(endBank)];
          if(startBank*endBank>=0||Math.min(from.x,to.x)>waterBounds.max.x||Math.max(from.x,to.x)<waterBounds.min.x)return [];
          return [entry(startBank),entry(endBank)];
        }
        dogTravel=createCompanionTravel(dog.root,{scene,accepts,speed:1.8,floorOffset:.012,markerColor:'#eac280',markerRadius:.23,markerLift:.08,faceOnArrival:()=>warming?hearth:camera.position,
          heightAt,waypoints});
        approachFire=()=>{
          const spots=[];
          for(const radius of [1.6,1.95,2.2])for(let i=0;i<16;i++){
            const a=i*Math.PI/8,x=hearth.x+radius*Math.cos(a),z=hearth.z+radius*Math.sin(a),y=heightAt(x,z);
            if(y!==undefined&&accepts(x,z))spots.push(new THREE.Vector3(x,y,z));
          }
          spots.sort((a,b)=>Math.abs(a.distanceTo(hearth)-1.6)-Math.abs(b.distanceTo(hearth)-1.6)||a.distanceToSquared(dog.root.position)-b.distanceToSquared(dog.root.position));
          return spots.some(point=>dogTravel.goTo(point));
        };
        walkHit=ray=>pickWalkTarget(ray,targets,{roots,minUp:.68,
          accepts:point=>accepts(point.x,point.z)&&heightAt(point.x,point.z)!==undefined});
        stage.addEventListener('ambient-screens',()=>{
          if(!shadowCabinet)return;
          boxes.push(new THREE.Box3().setFromObject(shadowCabinet));
          targets.push(shadowCabinet);
        },{once:true,signal:listeners.signal});
      }
      stage.dataset.companionDog='ready';
      if(greetButton)greetButton.disabled=false;
    }catch(error){if(!disposed){console.warn('Camp dog unavailable',error);stage.dataset.companionDog='error';}}
    if(screenWatch&&dog){
      const {x,z}=SHADOW_STAGE_POSITION;
      const ray=new THREE.Raycaster(new THREE.Vector3(x,30,z),new THREE.Vector3(0,-1,0));
      const floor=sourceTerrain?ray.intersectObject(sourceTerrain,false)[0]?.point.y??0:0;
      void loadShadowStage(listeners.signal,floor,camera.position.clone()).then(({root,prop})=>{
        if(disposed){disposeShadowStage(root);return;}
        shadowCabinet=root;scene.add(root);screenWatch.register(prop);request();
      }).catch(()=>{ /* The remaining camp still runs if the cabinet cannot load. */ });
    }
    updateStatus();request();
  }catch(error){sceneBridge.error();console.error('Natural campsite viewer:',error);status.textContent='三维暂未载入 · 下方仍可查看实际模型渲染';fallback.hidden=false;}
}
listen(window,'pagehide',()=>{
  disposed=true;listeners.abort();if(frameId!==null)cancelAnimationFrame(frameId);resizeObserver?.disconnect();controls?.dispose();
  footprints.dispose();screenWatch?.dispose();sceneBridge.dispose();journal?.dispose();dogTravel?.dispose();dog?.dispose();if(shadowCabinet)disposeShadowStage(shadowCabinet);
  parrot?.dispose();campSign?.dispose();
  geometries.forEach(g=>g.dispose());ownedMaterials.forEach(m=>m.dispose());textures.forEach(t=>t.dispose());renderer?.dispose();
});
init();
