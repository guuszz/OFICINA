export interface PwaRegistrationOptions {
  onUpdateAvailable?: (registration: ServiceWorkerRegistration) => void;
  onOfflineReady?: () => void;
}

let reloadForUpdate = false;

export async function registerPwa(
  options: PwaRegistrationOptions = {}
): Promise<ServiceWorkerRegistration | null> {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return null;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloadForUpdate) window.location.reload();
  });

  try {
    const registration = await navigator.serviceWorker.register('/sw.js', {
      scope: '/',
      updateViaCache: 'none',
    });

    if (registration.waiting) options.onUpdateAvailable?.(registration);

    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      if (!worker) return;

      worker.addEventListener('statechange', () => {
        if (worker.state !== 'installed') return;
        if (navigator.serviceWorker.controller) {
          options.onUpdateAvailable?.(registration);
        } else {
          options.onOfflineReady?.();
        }
      });
    });

    const update = () => {
      void registration.update().catch(() => {
        // A atualização será tentada novamente quando a conexão retornar.
      });
    };
    window.setInterval(update, 60 * 60 * 1000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') update();
    });

    return registration;
  } catch {
    return null;
  }
}

export function activatePwaUpdate(registration: ServiceWorkerRegistration) {
  if (!registration.waiting) return;
  reloadForUpdate = true;
  registration.waiting.postMessage({ type: 'SKIP_WAITING' });
}
