/**
 * Whether this page is at a RealTimeX cloud address, which lets only the owner
 * through. By itself, so that a page in the gallery names no local address.
 */
export const isCloudHost = (
  hostname = globalThis.window?.location?.hostname ?? ''
): boolean => /.\.cloud\.realtimex\.ai$/i.test(hostname);
