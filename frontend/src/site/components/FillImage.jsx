/** next/image with `fill`: the image covers its positioned parent. Below-the-fold images load lazily. */
export function FillImage({ src, alt, className = "", sizes, priority }) {
  return <img src={src} alt={alt} sizes={sizes} loading={priority ? "eager" : "lazy"} decoding="async"
    className={`absolute inset-0 h-full w-full ${className}`} style={{ color: "transparent" }} />;
}
