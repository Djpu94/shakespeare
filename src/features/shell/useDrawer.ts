import { useEffect, useRef } from "react";

export const LEFT_DRAWER = "(max-width: 859px)";
export const RIGHT_DRAWER = "(max-width: 1099px)";

/** ¿Coincide la media query? (`false` donde no hay `matchMedia`, p. ej. en tests). */
export const matches = (query: string) =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(query).matches;

/**
 * En ventanas estrechas los paneles laterales son cajones sobre el contenido:
 * al estrecharse se cierran (para no taparlo) y al ensanchar vuelven a como estaban.
 */
export function useDrawer(query: string, isOpen: () => boolean, setOpen: (open: boolean) => void) {
  const api = useRef({ isOpen, setOpen });
  api.current = { isOpen, setOpen };
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(query);
    let restore = false;
    const collapse = () => {
      restore = api.current.isOpen();
      if (restore) api.current.setOpen(false);
    };
    if (media.matches) collapse();
    const onChange = () => {
      if (media.matches) collapse();
      else if (restore) api.current.setOpen(true);
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [query]);
}
