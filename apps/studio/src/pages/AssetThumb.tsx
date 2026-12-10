import { useEffect, useState } from 'react';
import { assetUrl } from '../lib/store';

export function AssetThumb({ assetId, size = 64 }: { assetId: string; size?: number }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void assetUrl(assetId).then((u) => !cancelled && setUrl(u));
    return () => {
      cancelled = true;
    };
  }, [assetId]);
  return url ? (
    <img src={url} alt="" style={{ width: size, height: size, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--line)' }} />
  ) : (
    <span className="badge">missing image</span>
  );
}
