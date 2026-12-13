import http from 'node:http';
const html = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>RM Motos · Aprovação local</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#e6ebf2;font:14px system-ui;color:white;display:grid;grid-template-rows:auto 1fr;height:100dvh}
header{background:#12243e;padding:12px 3%;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
strong{color:#ffda25}button,a,summary{padding:10px 14px;font:inherit;font-weight:600;border-radius:10px;background:#233d5e;border:0;color:white;text-decoration:none;cursor:pointer}
button[aria-pressed=true]{background:#ffcf14;color:#142442}nav{display:flex;gap:5px;flex-wrap:wrap;margin-left:auto}
header details{position:relative}
header details div{position:absolute;z-index:2;top:100%;left:0;background:#12243e;border-radius:10px;padding:6px;display:grid;gap:5px;width:max-content}
iframe{border:none;background:white;display:block;margin:auto;width:100%;height:100%;box-shadow:0 4px 50px #11243e26;max-width:100%}
</style><header><strong>RM MOTOS</strong> Prévia local · Dados fictícios · Não pague o Pix
<details><summary>Equipe</summary><div>
<a target="loja" href="http://127.0.0.1:8000/admin/login.html?perfil=admin">Administração</a>
<a target="loja" href="http://127.0.0.1:8000/admin/login.html?perfil=staff">Funcionário</a>
</div></details>
<a target="loja" href="http://127.0.0.1:8000/">Loja</a>
<a target="loja" href="http://127.0.0.1:8000/checkout.html">Checkout</a>
<nav><button data-size="100%" aria-pressed="true">Desktop</button><button data-size="768px">Tablet</button><button data-size="390px">Celular</button></nav></header>
<iframe name="loja" title="Prévia navegável" src="http://127.0.0.1:8000/admin/login.html"></iframe>
<script>
document.querySelectorAll('header details a').forEach(link=>link.onclick=event=>{
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  document.querySelector('iframe').src=link.href
  link.closest('details').open=false
})
document.querySelectorAll('button').forEach(button=>button.onclick=()=>{
document.querySelector('iframe').style.width=button.dataset.size
document.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b===button)))
})
</script></html>`;
http
  .createServer((req, res) => {
    if (req.headers.host !== '127.0.0.1:8020' || req.url !== '/') return res.writeHead(404).end();
    res
      .writeHead(200, {
        'Content-Type': 'text/html;charset=UTF-8',
        'Cache-Control': 'no-store',
        'X-Frame-Options': 'DENY',
      })
      .end(html);
  })
  .listen(8020, '127.0.0.1');
