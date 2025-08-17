import { execa } from 'execa';

export async function isDockerAvailable(): Promise<boolean> {
  try {
    const res = await execa('docker', ['info'], { reject: false, timeout: 8000 });
    return res.exitCode === 0;
  } catch {
    return false;
  }
}

export async function ensureDockerImage(image: string): Promise<boolean> {
  const available = await isDockerAvailable();
  if (!available) return false;

  try {
    const inspect = await execa('docker', ['image', 'inspect', image], { reject: false });
    if (inspect.exitCode === 0) return true;
  } catch {}

  try {
    console.log(`Pulling Docker image: ${image} ...`);
    const pull = await execa('docker', ['pull', image], { reject: false, stdio: 'inherit' });
    return pull.exitCode === 0;
  } catch {
    return false;
  }
}

export async function ensureAnyDockerImage(images: string[]): Promise<string | null> {
  for (const img of images) {
    const ok = await ensureDockerImage(img);
    if (ok) return img;
  }
  return null;
}

