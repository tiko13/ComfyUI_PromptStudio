import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {runInNewContext} from 'node:vm';
import {defaultPose} from '../web/js/prompt-studio/generation/pose.js';
import {charactersFromPose} from '../web/js/prompt-studio/generation/scene.js';
import {cropProjects,poseSession,projectedPose} from '../web/js/prompt-studio/ui/pose-editor.js';
import {saveProject} from '../web/js/prompt-studio/vendor/realpose.js';
import {normalizeSpatialInput,normalizeSpatialStore} from '../web/js/prompt-studio/generation/spatial-inputs.js';
import {editableReferences,normalizeQwenReferences} from '../web/js/prompt-studio/generation/qwen-references.js';

test('vendored RealPose matches the reviewed build',()=>{
  const record=JSON.parse(readFileSync(new URL('./realpose-build.json',import.meta.url),'utf8'));
  const bundle=readFileSync(new URL('../web/js/prompt-studio/vendor/realpose.js',import.meta.url),'utf8');
  assert.equal(createHash('sha256').update(bundle.replaceAll('\r\n','\n')).digest('hex'),record.bundleSha256);
});

test('legacy poses preserve missing points, reset and multi-person data',()=>{
  const original=defaultPose();
  const data=structuredClone(original);
  data.people.push(defaultPose().people[0]);
  data.people[0].pose_keypoints_2d.splice(9,3,0,0,0);
  const {session}=poseSession(data,original);
  assert.deepEqual(projectedPose(session),data);
  assert.equal(session.canUndo,false);
  session.reset();
  assert.deepEqual(projectedPose(session),original);
});

test('editable projects retain rotations and visibility only in the chat and editor',()=>{
  const initial=defaultPose();
  const {session}=poseSession(initial,initial);
  const id=session.document.people[0].id;
  assert.ok(session.edit(id,'body',{angles:{yaw:25}}).ok);
  assert.ok(session.visibility(id,{part:'body',index:4},false).ok);
  const data=projectedPose(session);
  assert.equal(data.people[0].pose_keypoints_2d[14],0);
  const project=JSON.parse(JSON.stringify(saveProject(session)));
  const scene={elements:[{id:'one',type:'character',pose:data}],poseProjects:{one:project,two:project}};
  const stored=normalizeSpatialStore({$scene:scene,example:scene});
  assert.deepEqual(Object.keys(stored.$scene.poseProjects),['one']);
  assert.ok(!stored.example.poseProjects);
  assert.ok(!normalizeSpatialInput(stored.$scene).poseProjects);
  const restored=poseSession(data,initial,stored.$scene.poseProjects.one);
  assert.deepEqual(restored.warnings,[]);
  assert.equal(restored.session.state(id,'body').angles.yaw,25);
  const foreign=runInNewContext('JSON.parse(text)',{text:JSON.stringify(project)});
  assert.equal(poseSession(data,initial,foreign).session.state(id,'body').angles.yaw,25);
  assert.equal(restored.session.document.people[0].parts.body[4].present,true);
  assert.equal(restored.session.document.people[0].parts.body[4].visible,false);
  const image={filename:'sample.png',type:'input'};
  const refs=editableReferences([{image,pose:{data,original:initial,image,project}}]);
  assert.deepEqual(refs[0].pose.project,project);
  assert.ok(!normalizeQwenReferences(refs)[0].pose.project);
  for(const stale of [project,{schemaVersion:1}]){
    const fallback=poseSession(initial,initial,stale);
    assert.deepEqual(projectedPose(fallback.session),initial);
    assert.ok(fallback.warnings.length);
  }
});

test('moving an edited multi-person reference to a scene keeps calibrated local poses',()=>{
  const initial=defaultPose();
  initial.people.push(structuredClone(initial.people[0]));
  const {session}=poseSession(initial,initial);
  assert.ok(session.edit('person-2','body',{angles:{yaw:23}}).ok);
  const data=projectedPose(session), crops=[];
  const elements=charactersFromPose(data,800,600,'example',(i,...crop)=>{crops[i]=crop;});
  const projects=cropProjects({data,original:initial,project:saveProject(session)},crops);
  assert.equal(projects.length,2);
  const pose=elements[1].pose;
  const restored=poseSession(pose,pose,projects[1]);
  assert.deepEqual(restored.warnings,[]);
  assert.equal(restored.session.state('person-2','body').angles.yaw,23);
  assert.equal(restored.session.document.people.length,1);
});

test('off-frame rotations survive editing, preset resizing and scene transfer without edge joints',()=>{
  const initial=defaultPose();
  initial.canvas_width=512;
  const body=initial.people[0].pose_keypoints_2d;
  for (let i=0;i<body.length;i+=3) body[i]-=128;
  const {session}=poseSession(initial,initial);
  const id='person-1', turn={angles:{roll:90}};
  assert.equal(session.edit(id,'body',turn).code,'OUT_OF_BOUNDS');
  assert.ok(session.edit(id,'body',{...turn,allowOutside:true}).ok);
  const project=saveProject(session), data=projectedPose(session);
  const raw=project.currentPose.people[0].pose_keypoints_2d;
  assert.ok(raw[0]>512 && raw[30]<0);
  for(const index of [0,30]) assert.deepEqual(data.people[0].pose_keypoints_2d.slice(index,index+3),[0,0,0]);
  const restored=poseSession(data,initial,project);
  assert.deepEqual(restored.warnings,[]);
  assert.equal(restored.session.state(id,'body').angles.roll,90);
  const smaller=defaultPose(256,512);
  const target=poseSession(smaller,smaller).session;
  assert.ok(target.applyPerson(id,session.isolate(id)).ok);
  assert.ok(target.document.people[0].parts.body[0].x>256);
  const crops=[];
  const [item]=charactersFromPose(data,512,1024,'example',(i,...crop)=>{crops[i]=crop;});
  const [cropped]=cropProjects({data,original:initial,project},crops);
  const reopened=poseSession(item.pose,item.pose,cropped);
  assert.equal(reopened.session.state(id,'body').angles.roll,90);
});

test('personal pose files are ignored and absent from the Git index',()=>{
  const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
  for(const file of ['config/user/pose_presets.json','example.preset.json','backup/pose_presets.json'])
    assert.equal(git('check-ignore','--no-index',file),file);
  assert.equal(git('ls-files','--','config/user','*.preset.json','pose_presets.json','*/pose_presets.json'),'');
});
