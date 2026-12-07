"""Pack the forest viewer's scene without the grass meshes it replaces at runtime."""

import json
import struct
from pathlib import Path


STUDIES = Path(__file__).resolve().parents[1] / 'scene-runtime' / 'studies'
SOURCE = STUDIES / 'forest-camp-natural-v3' / 'forest-camp-dense-web.glb'
OUTPUT = STUDIES / 'forest-camp-natural-v4' / 'forest-camp-runtime.glb'


def read_glb(path):
    data = memoryview(path.read_bytes())
    signature, version, length, json_size, tag = struct.unpack_from('<4sIII4s', data)
    if (signature, version, length, tag) != (b'glTF', 2, len(data), b'JSON'):
        raise ValueError(f'Unsupported GLB: {path}')
    offset = 20 + json_size
    binary_size, binary_tag = struct.unpack_from('<I4s', data, offset)
    if binary_tag != b'BIN\x00' or offset + 8 + binary_size != len(data):
        raise ValueError(f'Invalid GLB data chunk: {path}')
    return json.loads(bytes(data[20:offset])), data[offset + 8:]


def compact(records, indices):
    ordered = sorted(set(indices))
    return [records[index] for index in ordered], {old: new for new, old in enumerate(ordered)}


def main():
    model, source = read_glb(SOURCE)
    if len(model['buffers']) != 1 or any(key in model for key in ('skins', 'animations')):
        raise ValueError('The forest runtime packer expects one static scene buffer')

    for node in model['nodes']:
        if node.get('extras', {}).get('component', '').startswith('05 | Grass -'):
            node.pop('mesh', None)

    mesh_nodes = [node for node in model['nodes'] if 'mesh' in node]
    model['meshes'], mesh_ids = compact(model['meshes'], (node['mesh'] for node in mesh_nodes))
    for node in mesh_nodes:
        node['mesh'] = mesh_ids[node['mesh']]

    primitives = [primitive for mesh in model['meshes'] for primitive in mesh['primitives']]
    if any('extensions' in primitive or 'targets' in primitive for primitive in primitives):
        raise ValueError('Unexpected geometry extension in the source forest')
    used_accessors = [index for primitive in primitives for index in primitive['attributes'].values()]
    used_accessors.extend(primitive['indices'] for primitive in primitives if 'indices' in primitive)
    model['accessors'], accessor_ids = compact(model['accessors'], used_accessors)
    for primitive in primitives:
        primitive['attributes'] = {name: accessor_ids[index] for name, index in primitive['attributes'].items()}
        if 'indices' in primitive:
            primitive['indices'] = accessor_ids[primitive['indices']]

    if any('sparse' in accessor for accessor in model['accessors']):
        raise ValueError('Unexpected sparse geometry in the source forest')
    references = [*model['accessors'], *model.get('images', [])]
    model['bufferViews'], view_ids = compact(model['bufferViews'], (item['bufferView'] for item in references))
    for item in references:
        item['bufferView'] = view_ids[item['bufferView']]

    binary = bytearray()
    for view in model['bufferViews']:
        binary.extend(b'\x00' * (-len(binary) % 4))
        original = view.get('byteOffset', 0)
        view['byteOffset'] = len(binary)
        binary.extend(source[original:original + view['byteLength']])
    model['buffers'][0]['byteLength'] = len(binary)
    binary.extend(b'\x00' * (-len(binary) % 4))

    metadata = json.dumps(model, ensure_ascii=False, separators=(',', ':')).encode()
    metadata += b' ' * (-len(metadata) % 4)
    with OUTPUT.open('wb') as output:
        output.write(struct.pack('<4sIII4s', b'glTF', 2, 28+len(metadata)+len(binary), len(metadata), b'JSON'))
        output.write(metadata)
        output.write(struct.pack('<I4s', len(binary), b'BIN\x00'))
        output.write(binary)
    print(f'{SOURCE.stat().st_size:,} → {OUTPUT.stat().st_size:,} bytes ({len(mesh_nodes)} mesh nodes)')


if __name__ == '__main__':
    main()
