import { useEffect, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { fetchProtectedMediaBlobUrl } from '../lib/api';

interface AuthImageProps {
  assetId: string | null | undefined;
  fallbackDataUrl?: string | null;
  alt: string;
  className?: string;
}

/**
 * Loads owner-protected media assets from /api/media/:assetId using the
 * Firebase ID token Bearer header and revokes the object URL on unmount.
 */
export function AuthImage({ assetId, fallbackDataUrl, alt, className = '' }: AuthImageProps) {
  const [src, setSrc] = useState<string | null>(fallbackDataUrl ?? null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;

    if (fallbackDataUrl) {
      setSrc(fallbackDataUrl);
      setFailed(false);
      return;
    }

    if (!assetId) {
      setSrc(null);
      setFailed(false);
      return;
    }

    setFailed(false);
    fetchProtectedMediaBlobUrl(assetId)
      .then((url) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        objectUrl = url;
        setSrc(url);
      })
      .catch(() => {
        if (active) {
          setSrc(null);
          setFailed(true);
        }
      });

    return () => {
      active = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [assetId, fallbackDataUrl]);

  if (!src || failed) {
    return (
      <div
        className={`flex items-center justify-center bg-[#080F1C] border tp-border text-xs tp-muted ${className}`}
        aria-label={alt}
      >
        <ImageIcon className="w-5 h-5 opacity-40" />
      </div>
    );
  }

  return <img src={src} alt={alt} referrerPolicy="no-referrer" className={className} />;
}
