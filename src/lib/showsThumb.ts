// Its own file so server components can call it (ProductThumb is a client one).
// Whether a photo-less product should show the generated brand/size badge on the
// public storefront. Covers anything in the tyre category — not just rows where
// product_type got set to 'tyre' (tubes/bias tyres are often stored as 'part').
export function showsThumb(p: any): boolean {
  return !!p && (
    p.product_type === 'tyre' ||
    p.category === 'Wheels & Tires' ||
    (p.tyre_width && p.tyre_profile && p.tyre_rim)
  )
}
