// Run manually with a reviewed RealPose checkout as the argument. Bundle only
// the browser library. No demos, local projects, detectors or preset stores.
import {createRequire} from "node:module";
import {createHash} from "node:crypto";
import {resolve, relative} from "node:path";
import {readFile, mkdir, writeFile} from "node:fs/promises";
if (!process.argv[2]) throw Error("Provide the RealPose source directory");
const root = resolve(process.argv[2]);
const require = createRequire(resolve(root, "package.json"));
const {build,version:esbuild} = require("esbuild");
const license = await readFile(resolve(root, "LICENSE"), "utf8");
const {outputFiles, metafile} = await build({
  absWorkingDir:root, bundle:true, format:"esm", target:"es2022", write:false, metafile:true,
  banner:{js:"/*! RealPose\n"+license.trim()+"\n*/"},
  stdin:{contents:`export {readPose, writePose, createSession, saveProject, loadProject, readPresetFile} from "./src/index.js";
    export {mountEditor} from "./src/controls/index.js";`,resolveDir:root},
});
for (const file of Object.keys(metafile.inputs)) {
  if (file !== "<stdin>" && !/^src\/[a-z]+\/[a-z]+\.js$|^src\/index\.js$/.test(file))
    throw Error("Unexpected RealPose dependency " + relative(root,resolve(root,file)));
}
const dir = resolve(import.meta.dirname,"../web/js/prompt-studio/vendor");
await mkdir(dir,{recursive:true});
const bundle = outputFiles[0].text.replaceAll("\r\n","\n").replace(/[ \t]+$/gm,"");
const target = resolve(dir, "realpose.js");
if (process.argv.includes("--verify-existing")) {
  if ((await readFile(target, "utf8")).replaceAll("\r\n","\n") !== bundle)
    throw Error("RealPose source does not reproduce the installed bundle");
} else await writeFile(target, bundle);
// The reviewed checkout may contain unpublished edits. Identify actual inputs
// instead of attributing the bundle to a potentially different Git commit.
const input = createHash("sha256");
for (const name of Object.keys(metafile.inputs).filter(name=>name!=="<stdin>").sort()) {
  const source = (await readFile(resolve(root,name),"utf8")).replaceAll("\r\n","\n");
  input.update(name+"\0"+source+"\0");
}
const record = {version:require("./package.json").version,esbuild,
  sourceSha256:input.digest("hex"),bundleSha256:createHash("sha256").update(bundle).digest("hex")};
await writeFile(resolve(import.meta.dirname,"realpose-build.json"), JSON.stringify(record,null,2)+"\n");
