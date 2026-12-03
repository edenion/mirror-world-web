const editor = new URLSearchParams(location.search).get('mode') === 'editor';
const route = editor
  ? import('./editor/Studio').then(module => module.openStudio())
  : import('./game').then(module => module.startGame());
void route.catch((error: unknown) => {
  console.error(error);
  const message = document.querySelector('#hint') ?? document.body.appendChild(document.createElement('p'));
  message.textContent = error instanceof Error ? error.message : '启动失败。';
});
