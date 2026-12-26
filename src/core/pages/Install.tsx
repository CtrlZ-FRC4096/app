import { askToInstall, hideInstall, useInstallOffer } from '../install'
import { INSTALL_STEPS } from '../push'
import { Panel } from '../ui'

/** On the home page: how to put the app on this device. Gone once it's installed, or after Not now. */
export function Install() {
  const offer = useInstallOffer()
  if (offer === null) return null
  return (
    <Panel title="Install the app">
      <div className="panel-body">
        <p style={{ margin: 0 }}>Get a Ctrl-Z icon that opens the app in its own window, with no web address to remember.</p>
        {offer === 'iphone-steps' && (
          <ol style={{ margin: 0, paddingLeft: '1.4em', display: 'grid', gap: 6 }}>
            {INSTALL_STEPS.map((step) => <li key={step}>{step}</li>)}
          </ol>
        )}
        <div className="toolbar">
          {offer === 'button' && <button type="button" className="btn btn-primary btn-lg" onClick={() => void askToInstall()}>Install</button>}
          <button type="button" className="btn btn-lg" onClick={hideInstall}>Not now</button>
        </div>
      </div>
    </Panel>
  )
}
