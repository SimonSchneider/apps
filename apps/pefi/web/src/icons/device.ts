// The icons of websites that every screen on this device shows.
import { useEffect, useState } from "preact/hooks";
import { siteIcon } from "../api.ts";
import { SiteIcons } from "./icons.ts";

export const siteIcons = new SiteIcons(siteIcon);

/** The icon of a website by its name, such as www.example.com, once it's here. */
export function useSiteIcon(host: string): string | undefined {
  const [icon, setIcon] = useState(() => siteIcons.get(host));
  useEffect(() => {
    const update = () => setIcon(siteIcons.get(host));
    update();
    void siteIcons.want(host);
    return siteIcons.subscribe(update);
  }, [host]);
  return icon;
}
