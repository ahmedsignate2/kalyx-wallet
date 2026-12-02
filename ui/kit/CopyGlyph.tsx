/**
 * Retour de copie : l'icône « copier » devient une coche pendant 1,2 s, avec un
 * petit rebond. On voit que c'est fait sans attendre le toast.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Animated, { ZoomIn } from 'react-native-reanimated';
import { Icon } from '../icon';
import { useReduceMotion } from '../../lib/reduceMotion';

export function useCopyFlash(ms = 1200): [boolean, () => void] {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const flash = useCallback(() => {
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), ms);
  }, [ms]);
  return [copied, flash];
}

export function CopyGlyph({ copied, size, color }: { copied: boolean; size: number; color: string }) {
  const reduce = useReduceMotion();
  return (
    <Animated.View key={copied ? 'done' : 'copy'} entering={reduce ? undefined : ZoomIn.duration(180)}>
      <Icon name={copied ? 'check' : 'copy'} size={size} color={color} />
    </Animated.View>
  );
}
