import { addressLanguage, type DisplayAddress } from '../utils/displayAddress'

/** A company's address as the viewer reads it and, beneath, its other version
 *  (utils/displayAddress). One component for the panel, the map's panel and the
 *  street map, so the three cannot come to show it differently. */
export default function AddressText({ address }: { address: DisplayAddress }) {
  return (
    <>
      <span lang={addressLanguage(address.primary)}>{address.primary}</span>
      {address.secondary && (
        <span className="address-other" lang={addressLanguage(address.secondary)}>{address.secondary}</span>
      )}
    </>
  )
}
