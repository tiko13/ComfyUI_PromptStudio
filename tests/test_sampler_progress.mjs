import test from 'node:test';
import assert from 'node:assert/strict';
import {planSamplerStep, recordSamplerEvent, samplerStepTotal} from '../web/js/prompt-studio/generation/sampler-progress.js';

const node = (class_type, inputs) => ({class_type, inputs});
const graph = {
  a: node('KSamplerAdvanced', {steps: 50, start_at_step: 0, end_at_step: 6, latent_image: ['empty', 0]}),
  levels: node('ManualSigmas', {sigmas: Array.from({length: 21}, (_, i) => 1-i/20).join(', ')}),
  b: node('SamplerCustomAdvanced', {sigmas: ['levels', 0], latent_image: ['a', 0]}),
  c: node('KCPP_PromptStudioSampler', {steps: 7, latent_image: ['b', 0]}),
  gate: node('PS_IntermediateChoice', {image: ['c', 0]}),
  later: node('KSampler', {steps: 40, latent_image: ['gate', 0]}),
  orphan: node('KSampler', {steps: 100, latent_image: ['empty', 0]}),
};

test('one choice segment sums actual sampler iterations across node-local resets', () => {
  const step = planSamplerStep(graph, ['gate']);
  const event = (type, detail) => recordSamplerEvent(step, {type, detail});
  assert.deepEqual(samplerStepTotal(step), {value: 0, max: 33});
  event('progress_state', {nodes: {a: {state: 'running', value: 0, max: 1}}});
  event('executing', 'a');
  event('progress', {value: 5, max: 6});
  event('progress', {node: 'a', value: 4, max: 6});
  assert.deepEqual(samplerStepTotal(step), {value: 5, max: 33});
  event('executing', {node: 'b'});
  event('progress_state', {nodes: {a: {state: 'finished'}, b: {state: 'running', value: 3, max: 20}}});
  assert.deepEqual(samplerStepTotal(step), {value: 9, max: 33});
  event('execution_success', {});
  assert.deepEqual(samplerStepTotal(step), {value: 33, max: 33});
  assert.equal(planSamplerStep(graph, ['later']), null);
});

test('cached samplers and non-sampling nodes do not cause a second bar', () => {
  const step = planSamplerStep(graph, ['gate']);
  recordSamplerEvent(step, {type: 'execution_cached', detail: {nodes: ['a','b']}});
  assert.equal(samplerStepTotal(step), null);
  assert.equal(planSamplerStep(graph, ['levels']), null);
});

test('resampled MOSS schedules use the selected step counts', () => {
  const prompt = {...graph, levels: node('CustomSigmas', {interpolate_to_steps: 11})};
  assert.deepEqual(samplerStepTotal(planSamplerStep(prompt, ['b'])), {value: 0, max: 17});
});
