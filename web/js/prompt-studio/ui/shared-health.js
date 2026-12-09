import {api} from '/scripts/api.js';
import {createHealthReader} from './polling.js';
export const readSharedHealth=createHealthReader({fetch:(...args)=>api.fetchApi(...args)});

export function monitorProviderHealth(scope, control, refresh, active, busyInterval) {
  const poll = scope.add(refresh, {
    interval: () => control.open || active() ? busyInterval : 30000,
    background: active,
  });
  control.addEventListener('toggle', () => { if (control.open) poll.wake(); });
  return poll;
}

// Identical health snapshots should not replace live text nodes or invalidate styles.
export function setStatusProperty(target, property, value) {
  if (target[property] !== value) target[property] = value;
}
