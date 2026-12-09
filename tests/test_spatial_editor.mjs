import assert from 'node:assert/strict';
import {test} from 'node:test';
import {normalizeSpatialInput, normalizeSpatialStore, applySpatialInputs, prepareSpatialInputs, layoutBinding, spatialInputsFromSnapshot, spatialContractKey} from '../web/js/prompt-studio/generation/spatial-inputs.js';
import {mossCatalog, mossProfile} from './moss-fixture.mjs';

test('submission prepares layout prose in one batch and preserves the authored layout and guide', async () => {
  const profile = await mossProfile(mossCatalog.find(p => p.id === 'moss_sft_controlled'));
  const value = normalizeSpatialInput({elements: [
    {id: 'cat', type: 'character', description: 'cat', palette: ['#ff0000']},
    {id: 'sign', type: 'text', description: 'cat', text: 'CAT sign'},
  ], guides: {color: {kind: 'color', image: {filename: 'cat.png'}}}});
  const snapshot = structuredClone(profile.snapshot);
  let requests = 0;
  const api = {async fetchApi(path, options) {
    requests++;
    assert.equal(path, '/promptstudio/prompt-studio/prepare-layout-texts');
    assert.deepEqual(JSON.parse(options.body), {texts: ['cat', 'CAT sign']});
    return {ok: true, json: async () => ({texts: ['kitten', 'kitten sign']})};
  }};
  await prepareSpatialInputs(snapshot, profile, value, api);
  const {boxesId} = layoutBinding(profile);
  const boxes = JSON.parse(snapshot.output[boxesId].inputs.bboxes);
  assert.deepEqual(boxes.map(b => [b.desc, b.text]), [['kitten', ''], ['kitten', 'kitten sign']]);
  const savedBox = snapshot.workflow.nodes.find(n => String(n.id) === boxesId).widgets_values[2][1];
  assert.equal(savedBox.metadata.text, 'kitten sign');
  assert.equal(spatialInputsFromSnapshot(snapshot, profile).elements[1].text, 'CAT sign');
  assert.deepEqual(snapshot.promptStudioSpatialInputs, value);
  for (const disabled of [{...value, enabled: false}, {...value, elements: []}]) {
    await prepareSpatialInputs(structuredClone(profile.snapshot), profile, disabled, api);
  }
  assert.equal(requests, 1);
});

test('generated-map provenance survives chat normalization without changing generation inputs', async () => {
  const profile = await mossProfile(mossCatalog.find(p => p.id === 'moss_sft_controlled'));
  const layoutSignature = JSON.stringify([['box', .1, .2, .3, .4]]);
  const value = normalizeSpatialInput({guides: {color: {image: {filename: 'regions.png'}, kind: 'color', layoutSignature}}});
  const stored = normalizeSpatialStore({[profile.id]: JSON.parse(JSON.stringify(value))})[profile.id];
  assert.equal(stored.guides.color.layoutSignature, layoutSignature);
  const withProvenance = structuredClone(profile.snapshot), withoutProvenance = structuredClone(profile.snapshot);
  applySpatialInputs(withProvenance, profile, stored);
  delete stored.guides.color.layoutSignature;
  applySpatialInputs(withoutProvenance, profile, stored);
  assert.deepEqual(withProvenance.output, withoutProvenance.output, 'Editor metadata must not enter generation inputs');
  assert.deepEqual(withProvenance.workflow, withoutProvenance.workflow);
  assert.equal(spatialInputsFromSnapshot(withProvenance, profile).guides.color.layoutSignature, layoutSignature);
  assert.equal(Object.hasOwn(normalizeSpatialInput(stored).guides.color, 'layoutSignature'), false, 'Older maps remain unchanged');
});

test('saved spatial settings restore independently, including disabled items and precise layer order', async () => {
  const profile = await mossProfile(mossCatalog.find(p => p.id === 'moss_sft_controlled'));
  const value = normalizeSpatialInput({contract: spatialContractKey(profile), enabled: false, alignment: 'crop',
    elements: [{id: 'back', x: .123456, type: 'character', description: 'Person'}, {id: 'front', type: 'text', text: 'OPEN'}],
    guides: {color: {enabled: false, kind: 'color', image: {filename: 'colors.png'}, layoutSignature: 'original'},
      depth: {kind: 'depth', input: 'photo', invert: true, image: {filename: 'depth.png'}}}});
  const snapshot = structuredClone(profile.snapshot);
  applySpatialInputs(snapshot, profile, value);
  const restored = spatialInputsFromSnapshot(JSON.parse(JSON.stringify(snapshot)));
  assert.deepEqual(restored, value, 'Metadata works even when the original workflow is unavailable');
  restored.elements[0].description = 'Changed';
  restored.guides.color.image.filename = 'changed.png';
  assert.deepEqual(snapshot.promptStudioSpatialInputs, value, 'The source generation stays independent');
});

test('legacy snapshots restore compiled layout, characters, palettes and named maps using saved graph', async () => {
  const profile = await mossProfile(mossCatalog.find(p => p.id === 'moss_sft_controlled'));
  const value = normalizeSpatialInput({alignment: 'stretch', elements: [
    {id: 'back', x: .12, y: .2, width: .3, height: .4, type: 'character', description: 'Person', palette: ['#abcdef']},
    {id: 'front', x: .1, y: .1, width: .2, height: .2, type: 'text', text: 'OPEN'},
  ], guides: {color: {kind: 'color', image: {filename: 'color.png', subfolder: 'maps', type: 'output'}},
    depth: {kind: 'depth', input: 'photo', invert: true, image: {filename: 'depth.png'}}}});
  const snapshot = structuredClone(profile.snapshot);
  applySpatialInputs(snapshot, profile, value);
  delete snapshot.promptStudioSpatialInputs;
  const original = structuredClone(snapshot);
  const restored = spatialInputsFromSnapshot(snapshot, {resultNodeIds: profile.resultNodeIds});
  assert.deepEqual(restored.elements.map(({id, ...element}) => element), value.elements.map(({id, ...element}) => element));
  assert.equal(restored.alignment, 'stretch');
  for (const key of ['color', 'depth']) assert.deepEqual(restored.guides[key], {...value.guides[key], fit: 'stretch'});
  const edited = structuredClone(snapshot);
  applySpatialInputs(edited, {...profile, snapshot}, restored);
  assert.deepEqual(edited.output, original.output, 'Editing prompts can reuse the restored spatial controls');
  assert.deepEqual(snapshot, original, 'Reading legacy settings does not mutate the saved workflow');
  assert.deepEqual(spatialInputsFromSnapshot({output: {}}).elements, []);
});
