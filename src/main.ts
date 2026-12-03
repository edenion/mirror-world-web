import { AudioManager } from '@audio/AudioManager';
import { AudioClock } from '@core/clock/AudioClock';
import { createGraphicsEngine } from '@render/EngineBootstrap';
import { HudController } from '@ui/HudController';

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('renderCanvas') as HTMLCanvasElement;
  const hudRoot = document.getElementById('hud-root') as HTMLElement;

  const audioManager = new AudioManager();
  const clock = new AudioClock(audioManager);
  const hud = new HudController(hudRoot);

  const engine = await createGraphicsEngine(canvas);
  console.info('[MirrorWorld] Graphics Engine Ready:', engine.description);

  hud.mountStartPrompt(async () => {
    await audioManager.unlock();
    clock.configure(120, 0, 0);
    clock.start();
    console.info('[MirrorWorld] AudioClock Started');
  });

  window.addEventListener('resize', () => engine.resize());
}

void bootstrap();
