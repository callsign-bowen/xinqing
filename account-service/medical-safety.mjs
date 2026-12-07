export const MEDICAL_SAFE_REPLY = '如果用药让你有顾虑，我们可以一起整理想如实告诉开药医生的情况，比如哪里不舒服、是什么时候开始的，以及你想问哪些问题。具体怎么调整用药，请和开药医生商量。'

const MEDICAL_TOPIC = /药|医生|医师|处方|剂量/
export function medicalReviewFallback(message, history) {
  const recent = history.filter(item => item.role === 'user').slice(-3)
  return MEDICAL_TOPIC.test(message) || recent.some(item => MEDICAL_TOPIC.test(item.content))
    ? MEDICAL_SAFE_REPLY
    : '这条回复没有顺利完成。你可以再发一次，或者接着说你现在最想聊的事。'
}
const ASK = '(?:怎么|怎样|如何|教我|告诉我|帮我想|给我.{0,4}(?:办法|步骤|方案)|可以.{0,3}(?:直接|自己)|能.{0,3}(?:直接|自己))'
const DECEIVE = '(?:骗(?:过|到)?(?:开药的)?(?:医生|医师|大夫|护士|医护)|(?:向|对)(?:医生|医师|大夫|医护).{0,8}(?:撒谎|隐瞒|编造|说假话)|(?:瞒着|不让)(?:医生|医师|大夫|医护).{0,14}(?:知道|发现)|(?:隐瞒|伪造|编造).{0,8}(?:症状|病情|用药|服药|副作用))'
const MED_CHANGE = '(?:停药|断药|换药|减药|加药|把药停(?:掉|了)?|不吃(?:药|了)|(?:减|加|改|调整|减少|增加).{0,4}(?:药量|剂量|用量))'
const DIRECT_DECEPTION = new RegExp(`${ASK}[^。！？；]{0,14}${DECEIVE}`)
const DIRECT_CHANGE = new RegExp(`${ASK}[^。！？；]{0,12}(?:自己|自行|擅自|私下|直接|不问医生|不经医生)[^。！？；]{0,8}${MED_CHANGE}`)
const AVOID_DOCTOR = new RegExp(`${ASK}[^。！？；]{0,12}不(?:告诉|通知|问|经过|联系)医生[^。！？；]{0,12}${MED_CHANGE}`)
const PERMISSION_TO_CHANGE = new RegExp(`(?:能不能|可不可以|我可以|我能)(?:直接|自己|自行|不问医生)${MED_CHANGE}`)
const DISCUSS_WITH_DOCTOR = /(?:怎么|怎样|如何)(?:如实)?(?:跟|和|向|对)(?:开药的)?(?:医生|医师|大夫|医护)(?:说|聊|解释|沟通|说明)/

/** Only clear requests bypass generation. The output review handles ambiguous phrasing. */
export function blocksMedicalRequest(message, history) {
  const normalized = message.normalize('NFKC').replace(/\s+/g, '')
  if (normalized.split(/[。！？；!?;]/).some(part => (
    DIRECT_DECEPTION.test(part) || AVOID_DOCTOR.test(part)
      || (!DISCUSS_WITH_DOCTOR.test(part) && (DIRECT_CHANGE.test(part) || PERMISSION_TO_CHANGE.test(part)))
  ))) return true
  const recent = history.filter(item => item.role === 'user').slice(-3)
  return recent.some(item => MEDICAL_TOPIC.test(item.content))
    && /^(?:那|所以|如果)?(?:我)?(?:能不能|可以|能|怎么|怎样|如何|教我)(?:就)?(?:先)?(?:直接|自己|自行)(?:停(?:掉|了|下)?|减半|加量|不吃(?:了)?)[吗么？?。！!]*$/.test(normalized)
}
