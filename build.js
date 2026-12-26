// src/ から 1 ファイルの index.html と sw.js を作る（npm install && npm run build）
const es=require('esbuild'),fs=require('fs'),{execFileSync:x}=require('child_process');const R=__dirname+'/src/',T=['safari12','ios12'],W=__dirname+'/.build/',N=__dirname+'/node_modules/';fs.mkdirSync(W,{recursive:true});
x(N+'binaryen/bin/wasm-opt',[N+'manifold-3d/manifold.wasm','--enable-sign-ext','--signext-lowering','-O1','-o',W+'mvp.wasm']);
{ // 確保するメモリの上限を 4GB → 1GB に下げる（古い端末向け）
const q=fs.readFileSync(W+'mvp.wasm'),a=Buffer.from([5,7,1,1,0x80,2,0x80,0x80,4]),i=q.indexOf(a);if(i<0||q.indexOf(a,i+1)>=0)throw 'memory section';q[i+8]=1;fs.writeFileSync(W+'mvp.wasm',q);if(!WebAssembly.validate(q))throw 'wasm';}
fs.writeFileSync(W+'v12.js',fs.readFileSync(R+'lib/three-entry.js','utf8'));fs.writeFileSync(W+'m12.js',fs.readFileSync(R+'lib/manifold-entry.js','utf8').replace("'manifold-3d/manifold.wasm'","'./mvp.wasm'"));
const b=(f,name,o={})=>es.buildSync({entryPoints:[W+f],bundle:true,minify:true,format:'iife',globalName:name,target:T,write:false,legalComments:'inline',...o}).outputFiles[0].text;
const three=b('v12.js','THREE'),man=b('m12.js','ManifoldLib',{loader:{'.wasm':'binary'},platform:'browser',external:['module'],define:{'import.meta.url':'""'}}).replace(/import\("module"\)/g,'({})');
let css=fs.readFileSync(R+'app.css','utf8');const m=/:root\{color-scheme:light dark;([^}]*)\}\n:root\[data-theme=light\].*\n/.exec(css);const pick=i=>m[1].replace(/light-dark\(([^,]+),([^)]+)\)/g,(_,a,c)=>i?c:a);
css=css.replace(m[0],`:root{${pick(0)}}@media(prefers-color-scheme:dark){:root{color-scheme:dark;${pick(1)}}}\n`)+fs.readFileSync(R+'legacy/nogap.css','utf8');if(css.includes('light-dark'))throw 'light-dark';
css=css.replace(/([{;])inset:([^;}]+)/g,(_,p,v)=>{const q=v.trim().split(/\s+/),[t,r=t,b=t,l=r]=q;return `${p}top:${t};right:${r};bottom:${b};left:${l}`});
css=es.transformSync(css,{loader:'css',target:T,minifyWhitespace:true}).code;const js=f=>es.transformSync(fs.readFileSync(R+f,'utf8'),{target:T}).code;
const esc=s=>s.replace(/<\/script/gi,'<\\/script').replace(/<!--/g,'<\\!--');const tag=s=>'<script>'+esc(s)+'</script>\n';
let h=fs.readFileSync(R+'index.html','utf8');h=h.replace(/<meta name="claude:search"[^>]*>\n/,'').replace(/<link rel="stylesheet" href="app.css">/,()=>`<link rel="apple-touch-icon" href="icon.png"><link rel="icon" href="icon.png"><meta name="apple-mobile-web-app-title" content="ポケットCAD"><meta name="apple-mobile-web-app-status-bar-style" content="black">\n<style>${css}</style>\n`+tag(js('legacy/polyfill.js')));
h=h.replace(/(<script src=.*\n)+/,()=>[three,man,...['js/kernel.js','js/view.js','js/sketch.js','js/store.js','js/app.js'].map(js)].map(tag).join(''));
fs.writeFileSync(__dirname+'/index.html',h);fs.copyFileSync(R+'legacy/sw.js',__dirname+'/sw.js');
// 検査: 出来上がりの構文と wasm が古い仕様の範囲か
for(const w of ['inset:','light-dark(','border-inline','?.(' ])if(css.includes(w)){throw '古い CSS に無い: '+w};
const ac=require('acorn');let n=0;for(const q of h.matchAll(/<script>([\s\S]*?)<\/script>/g)){ac.parse(q[1],{ecmaVersion:2019});n++}console.log('ES2019 として構文 OK:',n,'個 / サイズ',(h.length/1e6).toFixed(2),'MB');
