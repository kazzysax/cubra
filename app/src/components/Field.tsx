import { useEffect, useRef } from 'react';
import { startField, type FieldOptions } from '../lib/field';

/** The living stepped field. One per view. Type sits in the sky above it, never on the tiles. */
export function Field(props: FieldOptions) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { cam, pitch, spread, horizon, ice } = props;
  const lx = props.light?.[0];
  const lz = props.light?.[1];
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    return startField(cv, { cam, pitch, spread, horizon, ice, light: lx !== undefined && lz !== undefined ? [lx, lz] : undefined });
  }, [cam, pitch, spread, horizon, ice, lx, lz]);
  return <canvas ref={ref} aria-hidden="true" />;
}
