import Image from "next/image";

/** Full-screen loader between pages. Reduced-motion users see it without the moving line (globals.css). */
export function LogoLoading() {
  return (
    <div className="logo-loading" role="status">
      <Image src="/eyezheimer-mark.png" alt="" width={257} height={149} priority />
      <i aria-hidden="true" />
      <span>Loading</span>
    </div>
  );
}
