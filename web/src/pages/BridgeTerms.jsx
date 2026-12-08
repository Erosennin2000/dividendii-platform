// The two small pages around the USD wallet terms.
//
// BridgeReturn: where the wallet partner's page sends the customer back, with
// the signing reference in the address. We pass it to Bluum and carry on.
//
// SampleBridge: stands in for the partner's page while the site runs on
// sample data, so the whole trip can be tried without the real partner.
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../api.js'
import { useSession } from '../session.jsx'
import { Card, ErrorNote, Notice } from '../components/ui.jsx'

export function BridgeReturn() {
  const [params] = useSearchParams()
  const { refresh } = useSession()
  const navigate = useNavigate()
  const [error, setError] = useState(null)
  const sent = useRef(false)
  const id = params.get('signed_agreement_id') || params.get('signedAgreementId')

  useEffect(() => {
    if (!id || sent.current) return
    sent.current = true
    api.account
      .accept([{ disclosure_id: 'bridge_wallet_tos', accepted_at: new Date().toISOString(), signed_agreement_id: id }])
      .then(() => refresh())
      .then(() => navigate('/open-account', { replace: true }))
      .catch((e) =>
        // Bluum sometimes fails to record it even though the wallet partner has it. If the terms are no
        // longer on the list of things to sign, carry on instead of showing an error.
        api.account
          .outstanding()
          .then((r) => {
            if ((r.data || []).some((d) => d.id === 'bridge_wallet_tos')) return setError(e)
            return refresh().then(() => navigate('/open-account', { replace: true }))
          })
          .catch(() => setError(e)),
      )
  }, [id, refresh, navigate])

  if (!id) {
    return (
      <Card title="USD wallet terms">
        <Notice kind="warn" title="We did not get your acceptance back">
          The terms page did not send anything back to us. Please go back and open the terms again.
        </Notice>
        <button className="btn btn-primary" style={{ marginTop: 16 }} onClick={() => navigate('/open-account')}>Back to account opening</button>
      </Card>
    )
  }
  return (
    <Card title="USD wallet terms">
      {error ? (
        <div className="stack">
          <ErrorNote error={error} />
          <button className="btn btn-primary" onClick={() => navigate('/open-account')}>Back to account opening</button>
        </div>
      ) : (
        <p className="muted">Saving your acceptance…</p>
      )}
    </Card>
  )
}

export function SampleBridge() {
  const [params] = useSearchParams()
  const back = params.get('redirect_uri')
  function accept() {
    const id = (crypto.randomUUID && crypto.randomUUID()) || `sample-${Date.now()}-signature`
    const to = new URL(back)
    to.searchParams.set('signed_agreement_id', id)
    window.location.assign(to.toString())
  }
  return (
    <Card title="Sample page: USD wallet terms">
      <Notice kind="info" title="Sample only">
        This page stands in for the wallet partner's own page. On the real site you will see their terms here.
      </Notice>
      <div className="wrap" style={{ marginTop: 16 }}>
        <button className="btn btn-primary" disabled={!back} onClick={accept}>Accept the sample terms</button>
      </div>
    </Card>
  )
}
