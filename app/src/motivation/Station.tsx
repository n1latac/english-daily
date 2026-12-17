/**
 * A station of the route: a ring with a dot. `on` fills it; `lit` plays the lighting once
 * (ring pops in, the light comes on, a halo goes out) — see .station in motivation.css.
 */
export default function Station({ on, lit, size }: { on: boolean; lit?: boolean; size?: "lg" }) {
  return <span className={`station${on ? " on" : ""}${lit ? " lit" : ""}${size ? ` ${size}` : ""}`} aria-hidden="true"><i /></span>;
}
