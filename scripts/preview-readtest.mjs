// Local, dependency-free presentation preview. No upload or personal profile.
// node scripts/preview-readtest.mjs "C:\Program Files\Mozilla Firefox\firefox.exe"
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const firefox=process.argv[2];
if(!firefox||!fs.existsSync(firefox))throw new Error('Pass the installed firefox.exe path.');
const output=fs.mkdtempSync(path.join(os.tmpdir(),'golden-gate-readtest-preview-'));
const markdown=fs.readFileSync(path.join(root,'READTEST.md'),'utf8');
const references=[...markdown.matchAll(/(?:src|srcset)="([^"]+)"/g)].map(m=>m[1]);
for(const match of markdown.matchAll(/\]\((assets\/[^)]+)\)/g))references.push(match[1]);
for(const reference of references){
  const resolved=path.resolve(root,reference);
  if(!resolved.startsWith(root+path.sep)||!fs.existsSync(resolved))throw new Error('Missing/unsafe presentation asset: '+reference);
}
const mime={'.svg':'image/svg+xml','.png':'image/png','.gif':'image/gif','.mp4':'video/mp4'};
const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname.startsWith('/assets/')){
    const file=path.resolve(root,'.'+decodeURIComponent(url.pathname));
    if(!file.startsWith(path.join(root,'assets')+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
    res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');
    fs.createReadStream(file).pipe(res);return;
  }
  const dark=url.searchParams.get('appearance')==='dark';
  let body=markdown.replace(/<picture>\s*<source[^>]*>\s*(<img[^>]*>)\s*<\/picture>/g,(_,img)=>dark?img.replace(/-light\.svg/g,'-dark.svg'):img);
  if(url.searchParams.has('opening'))body=body.split('<p align="center"><sub>YOUR INTERFACE</sub></p>')[0];
  body=body.replace(/\[!\[([^\]]*)\]\((assets\/[^)]+)\)\]\((assets\/[^)]+\.mp4)\)/g,(_,alt,poster,video)=>`<video controls preload="metadata" width="100%" poster="/${poster}" src="/${video}" aria-label="${alt}"></video>`);
  body=body.replace(/^https:\/\/github\.com\/user-attachments\/assets\/[^\s]+$/gm,'<video controls preload="metadata" width="100%" src="/assets/videos/safox-golden-gate-2.mp4"></video>');
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>READTEST — local ${dark?'dark':'light'} preview</title><style>
    :root{color-scheme:${dark?'dark':'light'};--bg:${dark?'#0d1117':'#fff'};--ink:${dark?'#f0f6fc':'#1f2328'};--muted:${dark?'#9198a1':'#59636e'};--line:${dark?'#3d444d':'#d1d9e0'};--link:${dark?'#58a6ff':'#0969da'}}
    *{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
    main{max-width:1012px;padding:32px;margin:24px auto}p{margin:0 0 16px}h2,h3{font-weight:600;line-height:1.25;margin:24px 0 16px}h2{font-size:24px;border-bottom:1px solid var(--line);padding-bottom:.3em}h3{font-size:20px}a{color:var(--link);text-decoration:none}img,video{max-width:100%;height:auto;vertical-align:middle}sub{font-size:12px;color:var(--muted)}
  </style><main>${body}</main></html>`);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
try{
  await Promise.all(['light','dark'].map(async appearance=>{
    const profile=path.join(output,'profile-'+appearance);fs.mkdirSync(profile);
    const image=path.join(output,'opening-'+appearance+'.png');
    const args=['-headless','-no-remote','-profile',profile,'--window-size','1200,1600','--screenshot',image,`http://127.0.0.1:${server.address().port}/?appearance=${appearance}&opening=1`];
    await new Promise((resolve,reject)=>{
      const child=spawn(firefox,args,{windowsHide:true,stdio:'ignore'});
      const timer=setTimeout(()=>{child.kill();reject(new Error('Preview timed out'));},45000);
      child.on('error',reject);child.on('exit',code=>{clearTimeout(timer);code===0?resolve():reject(new Error('Firefox preview exited '+code));});
    });
    if(!fs.existsSync(image))throw new Error('Screenshot was not produced.');
    console.log('Preview:',image);
  }));
  console.log('PASS:',references.length,'local asset references; original README and screenshots unchanged.');
}finally{
  server.closeAllConnections();server.close();
  // Delete only profiles created by this invocation; retain the two preview PNGs.
  for(const appearance of ['light','dark']){
    const profile=path.join(output,'profile-'+appearance);
    if(path.dirname(profile)!==output||!path.basename(output).startsWith('golden-gate-readtest-preview-'))throw new Error('Unsafe preview cleanup path');
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  }
}
