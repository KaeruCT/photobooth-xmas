import { describe, expect, it } from 'vitest';
import { addFrame, summarize, type Sample } from './benchmark';
describe('benchmark aggregation',()=>{
 it('computes frame-rate over complete elapsed sample and mean inference',()=>{const s:Sample={mode:'both',startedAt:0,frames:0,elapsedMs:0,inferenceMs:[]};addFrame(s,'both',8,500);addFrame(s,'both',12,1000);expect(summarize(s)).toEqual({mode:'both',frames:2,elapsedMs:1000,renderFps:2,meanInferenceMs:10})});
 it('rejects mode changes within one sample',()=>{const s:Sample={mode:'camera',startedAt:0,frames:0,elapsedMs:0,inferenceMs:[]};expect(()=>addFrame(s,'both',3,20)).toThrow('mode changed')});
});
