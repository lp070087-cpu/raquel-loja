import {cp,mkdir,readdir,readFile,writeFile,unlink} from 'node:fs/promises';
const root=new URL('../',import.meta.url),output=new URL('../dist-public/',import.meta.url);
await mkdir(output,{recursive:true});
await unlink(new URL('previa-comprovante.html',output)).catch(error=>{if(error.code!=='ENOENT')throw error;});
for(const folder of ['assets','public','admin'])await cp(new URL(folder+'/',root),new URL(folder+'/',output),{recursive:true});
for(const entry of await readdir(root,{withFileTypes:true}))if(entry.isFile()&&entry.name.endsWith('.html')&&entry.name!=='previa-comprovante.html')await cp(new URL(entry.name,root),new URL(entry.name,output));
for(const file of ['manifest.webmanifest','sw.js'])await cp(new URL(file,root),new URL(file,output));
// The public bundle starts with empty fixtures and loads the live catalog via /api.
const fixtureModule=new URL('assets/js/dados.js',output);
let data=await readFile(fixtureModule,'utf8');
for(const name of ['PRODUTOS','CUPONS','AVALIACOES']){
  const declaration=new RegExp(`^export const ${name} = \\[\\r?\\n[\\s\\S]*?^\\];`,'m');
  if(!declaration.test(data))throw new Error('Expected fixture declaration: '+name);
  data=data.replace(declaration,`export const ${name} = [];`);
}
await writeFile(fixtureModule,data);
console.log('Static storefront built from allowlisted HTML, assets, public and admin only.');
