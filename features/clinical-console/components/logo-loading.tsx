import Image from "next/image";

/** Full-screen loader: the Eyezheimer eye wiggles and blinks. Reduced-motion users see it still (globals.css). */
export function LogoLoading() {
  return (
    <div className="logo-loading" role="status">
      <Image src="/eyezheimer-mark.png" alt="" width={257} height={149} priority />
      <strong>Loading</strong>
    </div>
  );
}
