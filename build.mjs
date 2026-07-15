// scripts/build-html.mjs
// src/FamReOps.jsx から自己完結型 index.html を再構築する

import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import {
  writeFileSync,
  readFileSync,
  mkdtempSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const projectRoot = process.cwd();
const componentPath = resolve(projectRoot, "src/FamReOps.jsx");
const outputPath = resolve(projectRoot, "index.html");

const tmp = mkdtempSync(join(tmpdir(), "famreops-"));
const entryPath = join(tmp, "main.jsx");
const jsPath = join(tmp, "app.js");
const tailwindInputPath = join(tmp, "tw.css");
const cssPath = join(tmp, "out.css");

const componentUrl = pathToFileURL(componentPath).href;

writeFileSync(
  entryPath,
  [
    `import React from "react";`,
    `import { createRoot } from "react-dom/client";`,
    `import FamReOps from ${JSON.stringify(componentUrl)};`,
    `createRoot(document.getElementById("root")).render(`,
    `  React.createElement(FamReOps)`,
    `);`,
    ``,
  ].join("\n"),
  "utf8",
);

await build({
  entryPoints: [entryPath],
  bundle: true,
  format: "iife",
  minify: true,
  loader: {
    ".js": "jsx",
    ".jsx": "jsx",
  },
  define: {
    "process.env.NODE_ENV": '"production"',
  },
  outfile: jsPath,
});

writeFileSync(
  tailwindInputPath,
  [
    "@tailwind base;",
    "@tailwind components;",
    "@tailwind utilities;",
    "",
  ].join("\n"),
  "utf8",
);

execFileSync(
  "npx",
  [
    "tailwindcss",
    "-i",
    tailwindInputPath,
    "-o",
    cssPath,
    "--content",
    componentPath,
    "--minify",
  ],
  {
    cwd: projectRoot,
    stdio: "inherit",
  },
);

const css = readFileSync(cssPath, "utf8");
const js = readFileSync(jsPath, "utf8");

const html = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta
  name="description"
  content="熟年別居・卒婚に伴う住まい、荷物、家財の段取りを整理するFamReOps試作版"
>
<title>暮らし再編コンシェルジュ｜FamReOps MVP</title>

<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link
  href="https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;500;700;800&display=swap"
  rel="stylesheet"
>

<style>${css}</style>
<style>
html,body {
  margin: 0;
  padding: 0;
  background: #fafaf8;
  -webkit-font-smoothing: antialiased;
}
body {
  font-family: "Noto Sans JP", sans-serif;
}
#root {
  min-height: 100vh;
}
</style>
</head>
<body>
<div id="root"></div>
<script>${js}</script>
</body>
</html>`;

writeFileSync(outputPath, html, "utf8");

console.log(
  "index.html rebuilt:",
  Buffer.byteLength(html),
  "bytes",
);
