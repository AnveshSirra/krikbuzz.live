import { useCallback, useEffect, useState } from "react";

export const REPLAY_SPEEDS = [0.5, 1, 2, 4] as const;
export type ReplaySpeed = (typeof REPLAY_SPEEDS)[number];

const BASE_INTERVAL_MS = 750;

export function useMatchReplay(totalDeliveries: number) {
  const [position, setPosition] = useState(totalDeliveries);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<ReplaySpeed>(1);

  useEffect(() => {
    setPosition(totalDeliveries);
    setPlaying(false);
  }, [totalDeliveries]);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setPosition((current) => Math.min(totalDeliveries, current + 1));
    }, Math.round(BASE_INTERVAL_MS / speed));
    return () => window.clearInterval(timer);
  }, [playing, speed, totalDeliveries]);

  useEffect(() => {
    if (playing && position >= totalDeliveries) {
      setPlaying(false);
    }
  }, [playing, position, totalDeliveries]);

  const toggle = useCallback(() => {
    setPlaying((current) => {
      if (!current && position >= totalDeliveries) {
        setPosition(0);
      }
      return !current;
    });
  }, [position, totalDeliveries]);

  const reset = useCallback(() => {
    setPlaying(false);
    setPosition(0);
  }, []);

  const finish = useCallback(() => {
    setPlaying(false);
    setPosition(totalDeliveries);
  }, [totalDeliveries]);

  const stepBack = useCallback(() => {
    setPlaying(false);
    setPosition((current) => Math.max(0, current - 1));
  }, []);

  const stepForward = useCallback(() => {
    setPlaying(false);
    setPosition((current) => Math.min(totalDeliveries, current + 1));
  }, [totalDeliveries]);

  const seek = useCallback(
    (next: number) => {
      setPlaying(false);
      setPosition(Math.max(0, Math.min(totalDeliveries, next)));
    },
    [totalDeliveries],
  );

  return {
    position,
    playing,
    speed,
    setSpeed,
    toggle,
    reset,
    finish,
    stepBack,
    stepForward,
    seek,
  };
}
