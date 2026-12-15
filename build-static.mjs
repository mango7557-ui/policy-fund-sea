import { build, transform } from "esbuild";
import { mkdtemp, readFile, readdir, rmdir, unlink } from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { publicOrigin } from "./src/public-site.mjs";

export const siteTitle = "바른자금 | 기업 자금조달 진단과 상담";
export const siteDescription = "중소기업·소상공인을 위한 바른자금의 무료 AI 사전 상담. 자금 용도와 기업 상황에 따라 검토할 방향, 판단 근거와 준비할 자료를 확인하고 상담 보고서를 만들 수 있습니다. 승인 여부와 실행금액은 해당 기관의 심사로 결정됩니다.";
const siteUrl = publicOrigin + "/";
const shareImage = `${publicOrigin}/bareun-share.jpg`;
const themeInit = `(function(){try{var t=localStorage.getItem('bareunfund-theme')||localStorage.getItem('fundsea-theme');document.documentElement.dataset.theme=t==='dark'?'dark':'light'}catch(e){document.documentElement.dataset.theme='light'}})();`;
const stylesheets = ["globals.css", "editorial.css", "admin.css", "maritime.css", "landing-entry.css", "landing-details.css", "service-unified.css", "master-admin.css", "notice-alias.css", "responsibility-risk.css", "diagnosis-accessibility.css", "data-bank.css", "chat-data-requests.css"];

export async function readStyles() {
  const sheets = await Promise.all(stylesheets.map(file => readFile(`src/app/${file}`, "utf8")));
  const source = sheets.join("\n").replace('@import "tailwindcss";', "");
  const { code } = await transform(source, { loader: "css", minify: true, charset: "utf8" });
  return code;
}

// Next serves public assets at the root. GitHub Pages uses a project subpath,
// and a local preview.html opens next to the public/ folder.
export async function staticBuildOptions(assetPrefix) {
  const publicFiles = (await readdir("public", { withFileTypes: true }))
    .filter(entry => entry.isFile())
    .map(entry => entry.name);
  return {
    bundle: true,
    jsx: "automatic",
    charset: "utf8",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [{
      name: "public-file-paths",
      setup(builder) {
        builder.onLoad({ filter: /\.tsx$/ }, async ({ path: sourcePath }) => {
          let contents = await readFile(sourcePath, "utf8");
          for (const name of publicFiles) {
            for (const prefix of ["/", "./"]) {
              contents = contents.replaceAll('"' + prefix + name + '"', '"' + assetPrefix + name + '"');
            }
          }
          return { contents, loader: "tsx", resolveDir: path.dirname(sourcePath) };
        });
      },
    }],
  };
}

export async function renderLanding(options) {
  const directory = await mkdtemp(path.resolve(".render-"));
  const file = path.join(directory, "landing.cjs");
  try {
    await build({
      ...options,
      stdin: {
        contents: `import { createElement } from 'react';
          import { renderToString } from 'react-dom/server';
          import ExperienceRouter from './src/components/ExperienceRouter';
          export default () => renderToString(createElement(ExperienceRouter));`,
        resolveDir: process.cwd(),
      },
      platform: "node",
      format: "cjs",
      packages: "external",
      outfile: file,
    });
    return createRequire(import.meta.url)(file).default();
  } finally {
    await unlink(file).catch(error => { if (error.code !== "ENOENT") throw error; });
    await rmdir(directory);
  }
}

export function renderPage({ body = "", scriptTag, styles, preloads = "", published = false }) {
  const shareMetadata = published ? `
    <link rel="canonical" href="${siteUrl}">
    <meta property="og:type" content="website">
    <meta property="og:locale" content="ko_KR">
    <meta property="og:site_name" content="바른자금">
    <meta property="og:title" content="${siteTitle}">
    <meta property="og:description" content="${siteDescription}">
    <meta property="og:url" content="${siteUrl}">
    <meta property="og:image" content="${shareImage}">
    <meta property="og:image:alt" content="바른자금 BAREUN FUND">
    <meta property="og:image:type" content="image/jpeg">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:image" content="${shareImage}">
    <script type="application/ld+json">${JSON.stringify({
      "@context":"https://schema.org", "@graph":[
        {"@type":"Organization","@id":`${siteUrl}#organization`,name:"프라임경영기술(주)",url:siteUrl,brand:{"@type":"Brand",name:"바른자금"},logo:`${publicOrigin}/bareun-brand.png`},
        {"@type":"WebSite","@id":`${siteUrl}#website`,name:"바른자금",url:siteUrl,inLanguage:"ko-KR",publisher:{"@id":`${siteUrl}#organization`}},
        {"@type":"WebPage","@id":`${siteUrl}#webpage`,url:siteUrl,name:siteTitle,description:siteDescription,inLanguage:"ko-KR",isPartOf:{"@id":`${siteUrl}#website`}}
      ]
    }).replace(/</g,"\\u003c")}</script>` : '<meta name="robots" content="noindex, nofollow">';
  return `<!doctype html>
<html lang="ko" data-theme="light">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${siteTitle}</title>
    <meta name="description" content="${siteDescription}">${shareMetadata}
    <script>${themeInit}</script>
    ${styles}${preloads}
  </head>
  <body>
    <noscript><p>상담과 입력 기능을 사용하려면 브라우저에서 자바스크립트를 켜 주세요.</p></noscript>
    <div id="root">${body}</div>
    ${scriptTag}
  </body>
</html>\n`;
}
