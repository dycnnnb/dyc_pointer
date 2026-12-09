import {copyFile, mkdir, readFile, writeFile} from "node:fs/promises";
import {parse, compileScript} from "vue/compiler-sfc";

const src = new URL("./src/", import.meta.url);
const dist = new URL("./dist/", import.meta.url);
const modules = new URL("./vue/", dist);
const vue = new URL("./node_modules/vue/", import.meta.url);
await mkdir(modules, {recursive: true});

function browserImports(code) {
  return code
    .replace(/from (["'])vue\1/g, 'from "/vue/runtime.js"')
    .replace(/from (["'])\.\.\/\.\.\/api\.js\1/g, 'from "/api.js"')
    .replace(/from (["'])(\.\/[^"']+)\.vue\1/g, 'from "$2.js"');
}

for (const name of ["App", "RealismButton", "TraceResult"]) {
  const filename = `${name}.vue`;
  const {descriptor, errors} = parse(await readFile(new URL(filename, src), "utf-8"), {filename});
  if (errors.length) throw new AggregateError(errors, filename);
  const script = compileScript(descriptor, {id: name, inlineTemplate: true, isProd: true});
  await writeFile(new URL(`${name}.js`, modules), browserImports(script.content));
}
for (const name of ["labels.js", "useAnywhere.js"]) {
  await writeFile(new URL(name, modules), browserImports(await readFile(new URL(name, src), "utf-8")));
}
const main = browserImports(await readFile(new URL("main.js", src), "utf-8"))
  .replace('from "./App.js"', 'from "/vue/App.js"');
await writeFile(new URL("app.js", dist), main);
await copyFile(new URL("dist/vue.runtime.esm-browser.prod.js", vue), new URL("runtime.js", modules));
await copyFile(new URL("LICENSE", vue), new URL("LICENSE.txt", modules));
console.log("Built Anywhere Vue modules in frontend/dist.");
