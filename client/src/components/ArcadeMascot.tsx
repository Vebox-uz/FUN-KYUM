import { useEffect, useRef, useState } from 'react';
import type { AnimationItem } from 'lottie-web';
import catAnimation from '../assets/animations/cat.json';
import starfishAnimation from '../assets/animations/starfish.json';
import watermelonAnimation from '../assets/animations/watermelon.json';
import animalsAnimation from '../assets/animations/animals.json';
import foodAnimation from '../assets/animations/food.json';
import natureAnimation from '../assets/animations/nature.json';
import objectsAnimation from '../assets/animations/objects.json';
import placesAnimation from '../assets/animations/places.json';
import actionsAnimation from '../assets/animations/actions.json';

export type ArcadeMascotVariant = 'cat' | 'starfish' | 'watermelon' | 'animals' | 'food' | 'nature' | 'objects' | 'places' | 'actions';

const ANIMATIONS = {
  cat: catAnimation,
  starfish: starfishAnimation,
  watermelon: watermelonAnimation,
  animals: animalsAnimation,
  food: foodAnimation,
  nature: natureAnimation,
  objects: objectsAnimation,
  places: placesAnimation,
  actions: actionsAnimation,
};
const FALLBACKS: Record<ArcadeMascotVariant, string> = {
  cat: '🐱',
  starfish: '⭐',
  watermelon: '🍉',
  animals: '🐶',
  food: '🍲',
  nature: '🏔️',
  objects: '⚙️',
  places: '📍',
  actions: '🚶',
};
// The source compositions include generous empty space around the characters.
// Crop only the viewport at render time; the cat's background layers were
// removed from the bundled copy as noted in assets/animations/CREDITS.md.
const VIEW_BOXES: Record<ArcadeMascotVariant, string> = {
  cat: '245 235 300 360',
  starfish: '210 100 380 380',
  watermelon: '18 25 68 45',
  animals: '35 65 540 470',
  food: '90 20 180 180',
  nature: '0 -25 300 350',
  objects: '10 5 110 120',
  places: '20 20 160 160',
  actions: '780 60 360 1040',
};
// Pause on a visible pose instead of showing an empty entrance frame.
const STATIC_FRAMES: Record<ArcadeMascotVariant, number> = {
  cat: 0,
  starfish: 0,
  watermelon: 100,
  animals: 20,
  food: 25,
  nature: 44,
  objects: 26,
  places: 500,
  actions: 7,
};

export type ArcadeMascotProps = {
  variant?: ArcadeMascotVariant;
  className?: string;
  /** Increment this value to play the bundled animation once, from the start. */
  playKey?: number;
};

/**
 * A small, optional Lottie mascot. It is deliberately paused until `playKey`
 * changes: decorative artwork must never become a distracting infinite loop.
 * The emoji remains visible if the player is unavailable, and motion is
 * disabled when the user requests reduced motion.
 */
export function ArcadeMascot({ variant = 'cat', className = '', playKey = 0 }: ArcadeMascotProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const instanceRef = useRef<AnimationItem | null>(null);
  const loadedRef = useRef(false);
  const playKeyRef = useRef(playKey);
  const [loaded, setLoaded] = useState(false);
  playKeyRef.current = playKey;

  useEffect(() => {
    setLoaded(false);
    loadedRef.current = false;
    instanceRef.current = null;
    const container = containerRef.current;
    if (!container || import.meta.env.MODE === 'test' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    let cancelled = false;
    void import('lottie-web/build/player/lottie_light').then(({ default: lottie }) => {
      if (cancelled || !containerRef.current) return;
      // Lottie can mutate animation data; give each mascot its own copy.
      const animationData = structuredClone(ANIMATIONS[variant]);
      const instance = lottie.loadAnimation({
        container: containerRef.current,
        renderer: 'svg',
        loop: false,
        autoplay: false,
        animationData,
        rendererSettings: { preserveAspectRatio: 'xMidYMid meet', focusable: false },
      });
      instanceRef.current = instance;
      instance.addEventListener('DOMLoaded', () => {
        if (cancelled) return;
        containerRef.current?.querySelector('svg')?.setAttribute('viewBox', VIEW_BOXES[variant]);
        loadedRef.current = true;
        setLoaded(true);
        // Show a useful first frame, then only play when explicitly requested.
        if (playKeyRef.current > 0) instance.goToAndPlay(0, true);
        else instance.goToAndStop(STATIC_FRAMES[variant], true);
      });
    }).catch(() => {
      // The emoji fallback is intentionally sufficient; animation is decoration.
    });
    return () => {
      cancelled = true;
      loadedRef.current = false;
      instanceRef.current?.destroy();
      instanceRef.current = null;
    };
  }, [variant]);

  useEffect(() => {
    if (playKey <= 0 || !loadedRef.current) return;
    instanceRef.current?.goToAndPlay(0, true);
  }, [playKey, loaded]);

  return <div className={`arcade-mascot arcade-mascot-${variant} ${loaded ? 'is-loaded' : ''} ${className}`.trim()} aria-hidden="true">
    <span className="arcade-mascot-fallback">{FALLBACKS[variant]}</span>
    <div ref={containerRef} className="arcade-mascot-lottie"/>
  </div>;
}
