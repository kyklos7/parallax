import { useCallback, useSyncExternalStore } from 'react';
import { EMPTY_VOICE_SNAPSHOT } from './voiceClient.js';

const noopSubscribe = () => () => {};
const emptySnapshot = () => EMPTY_VOICE_SNAPSHOT;

/**
 * Subscribe a component to a VoiceClient snapshot.
 * The client only emits when meaningful state changes (membership, tracks,
 * mute/deafen, device lists, speaking transitions, 2 s stats) — never per
 * audio frame.
 */
export function useVoice(client) {
  const subscribe = useCallback(
    (cb) => (client && typeof client.subscribe === 'function' ? client.subscribe(cb) : () => {}),
    [client]
  );
  const getSnapshot = useCallback(
    () => (client && typeof client.getSnapshot === 'function' ? client.getSnapshot() : EMPTY_VOICE_SNAPSHOT),
    [client]
  );
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** Device list + switching helpers for settings panels. */
export function useVoiceDevices(client) {
  const snapshot = useVoice(client);
  return {
    snapshot,
    devices: snapshot.devices,
    audioInputId: snapshot.audioInputId,
    audioOutputId: snapshot.audioOutputId,
    videoInputId: snapshot.videoInputId,
    canSelectOutput: snapshot.canSelectOutput,
    processing: snapshot.processing,
    refreshDevices: () => (client ? client.refreshDevices() : Promise.resolve()),
    setAudioInput: (id) => (client ? client.setAudioInput(id) : Promise.resolve(false)),
    setAudioOutput: (id) => (client ? client.setAudioOutput(id) : Promise.resolve(false)),
    setVideoInput: (id) => (client ? client.setVideoInput(id) : Promise.resolve(false)),
    setProcessing: (partial) => (client ? client.setProcessing(partial) : Promise.resolve(false)),
  };
}

export { noopSubscribe, emptySnapshot };
export default useVoice;
