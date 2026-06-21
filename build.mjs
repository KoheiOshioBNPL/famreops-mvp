// src/FamReOps.jsx から自己完結型 index.html を再構築する
import { build } from "esbuild";
import { execSync } from "node:child_process";
import { writeFileSync, readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tmp = mkdtempSync(join(tmpdir(), "famreops-"));
writeFileSync(join(tmp, "main.jsx"),
  `import React from "react";\nimport { createRoot } from "react-dom/client";\nimport FamReOps from "../src/FamReOps.jsx";\ncreateRoot(document.getElementById("root")).render(React.createElement(FamReOps));\n`);

await build({
  entryPoints: [join(tmp, "main.jsx")],
  bundle: true, format: "iife", minify: true,
  loader: { ".jsx": "jsx" }, define: { "process.env.NODE_ENV": '"production"' }, outfile: join(tmp, "app.js"),
});

writeFileSync(join(tmp, "tw.css"), "@tailwind base;\n@tailwind components;\n@tailwind utilities;\n");
execSync(`npx tailwindcss -i ${join(tmp,"tw.css")} -o ${join(tmp,"out.css")} --content ./src/FamReOps.jsx --minify`, { stdio: "inherit" });

const css = readFileSync(join(tmp, "out.css"), "utf8");
const js = readFileSync(join(tmp, "app.js"), "utf8");
const html = `<!doctype html>
<html lang="ja"><head>
<meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>FamReOps — 生活再編 実行計画ジェネレーター（MVP）</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;500;700;800&display=swap" rel="stylesheet">
<style>${css}</style>
<style>html,body{margin:0;padding:0;background:#FAFAF8;-webkit-font-smoothing:antialiased;}#root{min-height:100vh;}</style>
</head><body><div id="root"></div><script>${js}</script></body></html>`;
writeFileSync("index.html", html);
console.log("index.html rebuilt:", Buffer.byteLength(html), "bytes");
