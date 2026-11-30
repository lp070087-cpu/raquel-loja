if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(error => {
    console.warn('A instalação da RM Motos está indisponível nesta sessão.', error);
  });
}
