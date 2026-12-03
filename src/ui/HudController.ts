export class HudController {
  constructor(private readonly root: HTMLElement) {}

  public mountStartPrompt(onStart: () => void): void {
    this.root.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:center;width:100%;height:100%;pointer-events:auto;">
        <button id="btn-start" style="padding:14px 32px;font-size:18px;border:none;border-radius:8px;background:#ffffff;color:#08090d;cursor:pointer;font-weight:700;">
          点击启动 (解锁 Web Audio & WebGPU)
        </button>
      </div>
    `;
    const btn = this.root.querySelector<HTMLButtonElement>('#btn-start');
    btn?.addEventListener('click', () => {
      this.root.innerHTML = '';
      onStart();
    });
  }
}
