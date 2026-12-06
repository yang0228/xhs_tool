import { useState } from "react";

export default function ImageThumbnail({ src, alt = "" }: { src?: string | null; alt?: string }) {
  const [failedSrc, setFailedSrc] = useState("");
  if (src && src !== failedSrc) {
    return <img src={src} alt={alt} loading="lazy" onError={() => setFailedSrc(src)} />;
  }
  return <span className="image-placeholder">{src === undefined ? "加载中" : "预览不可用"}</span>;
}
