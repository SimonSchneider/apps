import { useEffect, useRef, useState } from "preact/hooks";
import type { Uploads } from "../uploads/uploads.ts";

/** The address of a file for an <img> or a link, once it's on this device. */
export function useUploadUrl(uploads: Uploads, id: string, wanted = true): string | undefined {
  const [loaded, setLoaded] = useState<{ id: string; url: string }>();
  useEffect(() => {
    if (!wanted || !id) return;
    let current = true;
    const load = () => void uploads.url(id).then((url) => current && url && setLoaded({ id, url }), () => {});
    load();
    const unsubscribe = uploads.subscribe(load);
    return () => {
      current = false;
      unsubscribe();
    };
  }, [wanted, id, uploads]);
  return loaded?.id === id ? loaded.url : undefined;
}

/** Shows a photo once it's on the screen and on the device. Until then, a blank box. */
export function Photo(props: { uploads: Uploads; id: string; class: string; alt?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setVisible(true), { rootMargin: "300px" });
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  const url = useUploadUrl(props.uploads, props.id, visible);
  return (
    <div ref={ref} class={props.class}>
      {url && <img src={url} alt={props.alt ?? ""} />}
    </div>
  );
}

/** How many files this device still has to send, and how many it has to fetch. */
export function useUploadCounts(uploads: Uploads): { waiting: number; missing: number } {
  const [counts, setCounts] = useState({ waiting: uploads.waiting, missing: uploads.missing });
  useEffect(() => {
    const update = () => setCounts((was) => (was.waiting === uploads.waiting && was.missing === uploads.missing ? was : { waiting: uploads.waiting, missing: uploads.missing }));
    update();
    return uploads.subscribe(update);
  }, [uploads]);
  return counts;
}
