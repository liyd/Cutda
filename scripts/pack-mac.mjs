import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");

function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: root, stdio: "inherit", shell: false });
  if (r.status !== 0) process.exit(r.status || 1);
}

run("npm", ["run", "build"]);
run("npx", ["electron-builder", "--mac", "dir", "--arm64"]);

const unpacked = path.join(root, "release/mac-arm64/cutda.app/Contents/Resources/app.asar.unpacked/node_modules");
const dest = path.join(unpacked, "sherpa-onnx-darwin-arm64");
fs.mkdirSync(unpacked, { recursive: true });

const packed = spawnSync("npm", ["pack", "sherpa-onnx-darwin-arm64@1.12.15", "--pack-destination", "/tmp"], {
  cwd: root,
  encoding: "utf8",
});
if (packed.status !== 0) {
  console.error(packed.stderr);
  process.exit(packed.status || 1);
}
const tgz = "/tmp/sherpa-onnx-darwin-arm64-1.12.15.tgz";
fs.rmSync(dest, { recursive: true, force: true });
fs.mkdirSync(dest, { recursive: true });
const extract = spawnSync("tar", ["-xzf", tgz, "-C", dest, "--strip-components=1"], { stdio: "inherit" });
if (extract.status !== 0) process.exit(extract.status || 1);

const linux = path.join(unpacked, "sherpa-onnx-linux-x64");
fs.rmSync(linux, { recursive: true, force: true });

const nodeFile = path.join(dest, "sherpa-onnx.node");
if (!fs.existsSync(nodeFile)) {
  console.error("Mac 转写库没有放进应用包");
  process.exit(1);
}
console.log("已放入 Apple Silicon 转写库:", nodeFile);
