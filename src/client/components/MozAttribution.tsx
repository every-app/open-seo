import logo from "@/client/assets/moz.png";

export function MozAttribution() {
  return (
    <a
      href="https://moz.com/"
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Data by Moz"
      className="inline-flex shrink-0 items-center"
    >
      <img src={logo} width={40} height={17} alt="Moz" />
    </a>
  );
}
