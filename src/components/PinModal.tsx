import { useState } from 'react'
import { FiEdit3, FiAlertCircle, FiLoader } from 'react-icons/fi'
import { useTranslation } from 'react-i18next'
import { pinFlag } from '../services/api'
import Modal from './Modal'

const OWNERSHIP_TYPES = ['majority', 'minority', 'controlling', 'full']

interface PinModalProps {
  flagId: string
  targetLabel: string
  onClose: () => void
  onPinned?: () => void
}

export default function PinModal({ flagId, targetLabel, onClose, onPinned }: PinModalProps) {
  const { t } = useTranslation()
  const [stake,   setStake]   = useState<string>('')
  const [otype,   setOtype]   = useState<string>('')
  const [error,   setError]   = useState<string | null>(null)
  const [loading, setLoading] = useState<boolean>(false)

  const stakeNum = stake.trim() === '' ? undefined : Number(stake)
  const stakeValid = stakeNum !== undefined && !Number.isNaN(stakeNum) && stakeNum >= 0 && stakeNum <= 100
  const canSubmit = stakeValid || otype !== ''   // backend needs at least one field

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      const body: { stake_percent?: number; ownership_type?: string } = {}
      if (stakeValid) body.stake_percent = stakeNum
      if (otype) body.ownership_type = otype
      await pinFlag(flagId, body)
      onPinned?.()
      onClose()
    } catch {
      setError(t('pin.error'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <Modal label={t('pin.title')} onClose={onClose}>
      <h2 className="modal__heading"><FiEdit3 /> {t('pin.title')}</h2>
      <p className="modal__note">{t('pin.subtitle', { name: targetLabel })}</p>

      <form className="modal__form" onSubmit={submit}>
        <label className="modal__label" htmlFor="pin-stake">{t('pin.stake')}</label>
        <input id="pin-stake" className="modal__input" type="number" min={0} max={100} step="0.1"
               placeholder={t('pin.stakePlaceholder')}
               value={stake} onChange={e => setStake(e.target.value)} />

        <label className="modal__label" htmlFor="pin-type">{t('pin.type')}</label>
        <select id="pin-type" className="modal__input" value={otype} onChange={e => setOtype(e.target.value)}>
          <option value="">{t('pin.typeUnchanged')}</option>
          {OWNERSHIP_TYPES.map(o => (
            <option key={o} value={o}>{t(`ownershipType.${o}`)}</option>
          ))}
        </select>

        {error && <div className="modal__error"><FiAlertCircle /> {error}</div>}

        <button className="modal__submit" type="submit" disabled={loading || !canSubmit}>
          {loading ? <><FiLoader className="spin" /> {t('pin.saving')}</> : t('pin.submit')}
        </button>
      </form>
    </Modal>
  )
}
