import { SellerShell } from './SellerShell'
import '../styles/reseller-workspace.css'

export function ResellerPanelLayout({ children }) {
  return <SellerShell><div className="cz-panel-shell cam-workspace rs-legacy">
    <div className="reseller-main">{children}</div>
  </div></SellerShell>
}
