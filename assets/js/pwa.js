if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(error => {
    console.warn('A instalação da RM Motos está indisponível nesta sessão.', error);
  });
}

let installPrompt;
const installed=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
window.addEventListener('beforeinstallprompt',event=>{
  if(!location.pathname.startsWith('/admin/'))return;
  event.preventDefault();
  installPrompt=event;
  window.dispatchEvent(new Event('rm-install-change'));
});
window.addEventListener('appinstalled',()=>{installPrompt=null;window.dispatchEvent(new Event('rm-install-change'));});
export function installCard(card) {
  const button=card.querySelector('button');
  const message=card.querySelector('[role=status]');
  const render=()=>{
    button.disabled=installed();
    button.textContent=installed()?'Aplicativo instalado':'Instalar aplicativo';
  };
  button.onclick=async()=>{
    if(!installPrompt){
      message.textContent=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)
        ? 'No Safari, toque em Compartilhar, depois em Adicionar à Tela de Início.'
        : 'No menu do navegador, procure Instalar aplicativo ou Adicionar à tela inicial. Se a opção não aparecer, abra o painel diretamente no Chrome ou Edge.';
      return;
    }
    const prompt=installPrompt;installPrompt=null;
    try {
      await prompt.prompt();
      message.textContent=(await prompt.userChoice).outcome==='accepted'?'Instalação solicitada.':'Instalação cancelada.';
    } catch {
      message.textContent='O navegador não abriu a instalação. Use a opção de instalar no menu do navegador.';
    }
    render();
  };
  window.addEventListener('rm-install-change',function update(){if(!card.isConnected){window.removeEventListener('rm-install-change',update);return;}render();});
  render();
}
