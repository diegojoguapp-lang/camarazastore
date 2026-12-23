import { Suspense, lazy, useEffect, useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { getCurrentProfile, getCurrentSession } from './lib/roles'
import { Layout, AdminLayout } from './components/Layout'
import { AdminRoute, ResellerRoute, RoleRoute } from './components/ProtectedRoute'

function lazyNamed(loader, exportName) {
  return lazy(() => loader().then((module) => ({ default: module[exportName] })))
}

const Home = lazyNamed(() => import('./pages/CommercialPortal'), 'PortalHome')
const TradeCatalog = lazyNamed(() => import('./pages/TradeCatalog'), 'TradeCatalog')
const Cashier = lazyNamed(() => import('./pages/Cashier'), 'Cashier')
const catalogRoles = ['reseller','wholesaler','admin']
const registerRoles = ['cashier','admin']
const Dispatch = lazyNamed(() => import('./logistics/Admin'), 'Dispatch')
const Driver = lazyNamed(() => import('./logistics/Driver'), 'Driver')
const DeliveryOrder = lazyNamed(() => import('./logistics/Order'), 'DeliveryOrder')
const webSalesRoles = ['web_sales','admin','cashier']
const WebSales = lazyNamed(() => import('./pages/WebSales'), 'WebSales')
const resellerRoles = ['reseller','admin']
const Reventa = lazyNamed(() => import('./pages/Reventa'), 'Reventa')
const Catalogo = lazyNamed(() => import('./pages/Catalogo'), 'Catalogo')
const ProductDetail = lazyNamed(() => import('./pages/ProductDetail'), 'ProductDetail')
const ResellerOrder = lazyNamed(() => import('./pages/ResellerOrder'), 'ResellerOrder')
const Login = lazyNamed(() => import('./pages/Login'), 'Login')
const ResellerSignup = lazyNamed(() => import('./pages/ResellerSignup'), 'ResellerSignup')
const PasswordRecovery = lazyNamed(() => import('./pages/PasswordRecovery'), 'PasswordRecovery')
const UpdatePassword = lazyNamed(() => import('./pages/UpdatePassword'), 'UpdatePassword')
const Reglas = lazyNamed(() => import('./pages/Reglas'), 'Reglas')
const Ayuda = lazyNamed(() => import('./pages/Ayuda'), 'Ayuda')
const Materiales = lazyNamed(() => import('./pages/Materiales'), 'Materiales')
const Redes = lazyNamed(() => import('./pages/Redes'), 'Redes')

const AdminDashboard = lazyNamed(() => import('./pages/admin/AdminDashboard'), 'AdminDashboard')
const ProductList = lazyNamed(() => import('./pages/admin/ProductList'), 'ProductList')
const ProductDrafts = lazyNamed(() => import('./pages/admin/ProductDrafts'), 'ProductDrafts')
const ProductForm = lazyNamed(() => import('./pages/admin/ProductForm'), 'ProductForm')
const RetailCategoriesAdmin = lazyNamed(() => import('./pages/admin/RetailCategoriesAdmin'), 'RetailCategoriesAdmin')
const RetailBannersAdmin = lazyNamed(() => import('./pages/admin/RetailBannersAdmin'), 'RetailBannersAdmin')
const InventoryAdmin = lazyNamed(() => import('./pages/admin/InventoryAdmin'), 'InventoryAdmin')
const QuickCount = lazyNamed(() => import('./pages/admin/QuickCount'), 'QuickCount')
const InventoryHistory = lazyNamed(() => import('./pages/admin/InventoryHistory'), 'InventoryHistory')
const SuppliersAdmin = lazyNamed(() => import('./pages/admin/SuppliersAdmin'), 'SuppliersAdmin')
const FinanceAdmin = lazyNamed(() => import('./pages/admin/FinanceAdmin'), 'FinanceAdmin')
const MonthlyFinancePlan = lazyNamed(() => import('./pages/admin/MonthlyFinancePlan'), 'MonthlyFinancePlan')
const CashAdmin = lazyNamed(() => import('./pages/admin/CashAdmin'), 'CashAdmin')
const ExpensesAdmin = lazyNamed(() => import('./pages/admin/ExpensesAdmin'), 'ExpensesAdmin')
const BillingAdmin = lazyNamed(() => import('./pages/admin/BillingAdmin'), 'BillingAdmin')
const PurchasesAdmin = lazyNamed(() => import('./pages/admin/PurchasesAdmin'), 'PurchasesAdmin')
const PurchaseForm = lazyNamed(() => import('./pages/admin/PurchaseForm'), 'PurchaseForm')
const PurchaseDetail = lazyNamed(() => import('./pages/admin/PurchaseDetail'), 'PurchaseDetail')
const ReportsAdmin = lazyNamed(() => import('./pages/admin/ReportsAdmin'), 'ReportsAdmin')
const ProfitsAdmin = lazyNamed(() => import('./pages/admin/DailyTrade'), 'ProfitsAdmin')
const RestockAdmin = lazyNamed(() => import('./pages/admin/DailyTrade'), 'RestockAdmin')
const HelpVideosAdmin = lazyNamed(() => import('./pages/admin/HelpVideosAdmin'), 'HelpVideosAdmin')
const SocialLinksAdmin = lazyNamed(() => import('./pages/admin/SocialLinksAdmin'), 'SocialLinksAdmin')
const ResellersAdmin = lazyNamed(() => import('./pages/admin/ResellersAdmin'), 'ResellersAdmin')
const AdminSecurity = lazyNamed(() => import('./pages/admin/AdminSecurity'), 'AdminSecurity')
const DesignReview = lazyNamed(() => import('./pages/admin/DesignReview'), 'DesignReview')
const SalesAdmin = lazyNamed(() => import('./pages/admin/SalesAdmin'), 'SalesAdmin')
const DailyOperations = lazyNamed(() => import('./pages/admin/DailyOperations'), 'DailyOperations')
const SaleForm = lazyNamed(() => import('./pages/admin/SaleForm'), 'SaleForm')
const SaleDetail = lazyNamed(() => import('./pages/admin/SaleDetail'), 'SaleDetail')
const CustomersAdmin = lazyNamed(() => import('./pages/admin/CustomersAdmin'), 'CustomersAdmin')
const CustomerDetail = lazyNamed(() => import('./pages/admin/CustomerDetail'), 'CustomerDetail')
const CommissionsAdmin = lazyNamed(() => import('./pages/admin/CommissionsAdmin'), 'CommissionsAdmin')
const CommissionBatchDetail = lazyNamed(() => import('./pages/admin/CommissionBatchDetail'), 'CommissionBatchDetail')
const CommissionPaymentForm = lazyNamed(() => import('./pages/admin/CommissionPaymentForm'), 'CommissionPaymentForm')
const CommissionPaymentDetail = lazyNamed(() => import('./pages/admin/CommissionPaymentDetail'), 'CommissionPaymentDetail')
const CommissionPayments = lazyNamed(() => import('./pages/admin/CommissionPayments'), 'CommissionPayments')

const PanelHome = lazyNamed(() => import('./pages/panel/PanelHome'), 'PanelHome')
const SellerHome = lazyNamed(() => import('./pages/panel/SellerHub'), 'SellerHome')
const SellerTools = lazyNamed(() => import('./pages/panel/SellerHub'), 'SellerTools')
const SellerShop = lazyNamed(() => import('./pages/panel/PersonalStore'), 'SellerShop')
const CustomerShop = lazyNamed(() => import('./pages/panel/PersonalStore'), 'CustomerShop')
const SellerShell = lazyNamed(() => import('./components/SellerShell'), 'SellerShell')
const PanelSales = lazyNamed(() => import('./pages/panel/PanelSales'), 'PanelSales')
const BankAccount = lazyNamed(() => import('./pages/panel/BankAccount'), 'BankAccount')
const PanelPayments = lazyNamed(() => import('./pages/panel/PanelPayments'), 'PanelPayments')
const PanelPaymentDetail = lazyNamed(() => import('./pages/panel/PanelPaymentDetail'), 'PanelPaymentDetail')
const PanelSaleDetail = lazyNamed(() => import('./pages/panel/PanelSaleDetail'), 'PanelSaleDetail')
const PanelProgress = lazyNamed(() => import('./pages/panel/PanelProgress'), 'PanelProgress')
const PanelProfile = lazyNamed(() => import('./pages/panel/PanelProfile'), 'PanelProfile')

function Public({ children, standalone = false }) {
  const [access,setAccess]=useState('loading')
  useEffect(()=>{
    let mounted=true
    async function check(){
      const session=await getCurrentSession()
      const profile=session ? await getCurrentProfile() : null
      if(mounted) setAccess(['cashier','web_sales','driver'].includes(profile?.role) ? profile.role : 'public')
    }
    check().catch(()=>{if(mounted)setAccess('error')})
    return ()=>{mounted=false}
  },[])
  if(access==='loading')return <RouteFallback/>
  if(access==='error')return <p>No se pudo verificar la sesión. <button onClick={()=>window.location.reload()}>Reintentar</button></p>
  if(access==='driver')return <Navigate to="/delivery" replace/>
  if(access==='cashier')return <Navigate to="/admin/caja" replace/>
  if(access==='web_sales')return <Navigate to="/ventas-web" replace/>
  return standalone ? children : <Layout>{children}</Layout>
}
function LoginPage(){
  const {state}=useLocation()
  return state?.from==='/admin/caja'||state?.requireAdmin ? <Login registerOnly/> : <Public><Login/></Public>
}
function Admin({ children }) {
  return <AdminRoute>{profile => <AdminLayout profile={profile}>{children}</AdminLayout>}</AdminRoute>
}
function Panel({ children }) {
  return <ResellerRoute>{children}</ResellerRoute>
}

function RouteFallback() {
  return <div className="page"><div className="container"><div className="ds-skeleton-card"><span /><strong /><p /></div></div></div>
}

export default function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/" element={<RoleRoute role={catalogRoles}>{profile => profile.role === 'reseller' ? <SellerHome/> : <Home profile={profile}/>}</RoleRoute>} />
          <Route path="/tienda/:slug" element={<CustomerShop/>} />
          <Route path="/registro" element={<Public><ResellerSignup /></Public>} />
          <Route path="/reventa" element={<Public><Reventa /></Public>} />
          <Route path="/precio-mayorista" element={<RoleRoute role={catalogRoles}>{profile => <TradeCatalog profile={profile}/>}</RoleRoute>} />
          <Route path="/catalogo" element={<RoleRoute role={catalogRoles}>{profile => profile.role === 'wholesaler' ? <TradeCatalog profile={profile}/> : profile.role === 'reseller' ? <SellerShell catalog><Catalogo reseller /></SellerShell> : <Public><Catalogo /></Public>}</RoleRoute>} />
          <Route path="/producto/:slug" element={<RoleRoute role={resellerRoles}>{profile => profile.role === 'reseller' ? <SellerShell catalog><ProductDetail reseller /></SellerShell> : <Public><ProductDetail /></Public>}</RoleRoute>} />
          <Route path="/producto/:slug/cargar-venta" element={<RoleRoute role={resellerRoles}>{profile => profile.role === 'reseller' ? <DeliveryOrder key={profile.id}/> : <ResellerOrder key={profile.id} account={profile.id} />}</RoleRoute>} />
          <Route path="/materiales" element={<RoleRoute role={resellerRoles}><Public><Materiales /></Public></RoleRoute>} />
          <Route path="/ayuda" element={<Public><Ayuda /></Public>} />
          <Route path="/reglas" element={<Public><Reglas /></Public>} />
          <Route path="/redes" element={<Public><Redes /></Public>} />
          <Route path="/login" element={<LoginPage/>} />
          <Route path="/recuperar-contrasena" element={<Public><PasswordRecovery /></Public>} />
          <Route path="/actualizar-contrasena" element={<Public><UpdatePassword /></Public>} />
          <Route path="/panel" element={<Panel><SellerHome /></Panel>} />
          <Route path="/panel/hoy" element={<Panel><PanelHome /></Panel>} />
          <Route path="/panel/tienda" element={<Panel><SellerShop /></Panel>} />
          {['asistente','academia','ganancias','cuenta','ideas'].map(tool => <Route key={tool} path={'/panel/'+tool} element={<Panel><SellerTools tool={tool}/></Panel>} />)}
          <Route path="/panel/pedidos/nuevo" element={<Panel><DeliveryOrder /></Panel>} />
          <Route path="/panel/ventas" element={<Panel><PanelSales /></Panel>} />
          <Route path="/panel/ventas/:id" element={<Panel><PanelSaleDetail /></Panel>} />
          <Route path="/panel/cuenta-bancaria" element={<Panel><BankAccount /></Panel>} />
          <Route path="/panel/pagos" element={<Panel><PanelPayments /></Panel>} />
          <Route path="/panel/pagos/:id" element={<Panel><PanelPaymentDetail /></Panel>} />
          <Route path="/panel/progreso" element={<Panel><PanelProgress /></Panel>} />
          <Route path="/panel/rendimiento" element={<Navigate to="/panel/progreso" replace />} />
          <Route path="/panel/logros" element={<Navigate to="/panel/progreso?seccion=logros" replace />} />
          <Route path="/panel/perfil" element={<Panel><PanelProfile /></Panel>} />
          <Route path="/admin" element={<Admin><AdminDashboard /></Admin>} />
          <Route path="/delivery" element={<RoleRoute role="driver">{profile => <Driver key={profile.id} profile={profile}/>}</RoleRoute>} />
          <Route path="/ventas-web" element={<RoleRoute role={webSalesRoles}>{profile => <WebSales profile={profile}/>}</RoleRoute>} />
          <Route path="/admin/catalogo-mayorista" element={<Admin><TradeCatalog preview /></Admin>} />
          <Route path="/admin/productos" element={<Admin><ProductList /></Admin>} />
          <Route path="/admin/productos/sin-terminar" element={<Admin><ProductDrafts /></Admin>} />
          <Route path="/admin/productos/nuevo" element={<Admin><ProductForm /></Admin>} />
          <Route path="/admin/productos/:id/editar" element={<Admin><ProductForm /></Admin>} />
          <Route path="/admin/categorias-retail" element={<Admin><RetailCategoriesAdmin /></Admin>} />
          <Route path="/admin/banners-retail" element={<Admin><RetailBannersAdmin /></Admin>} />
          <Route path="/admin/inventario" element={<Admin><InventoryAdmin /></Admin>} />
          <Route path="/admin/inventario/conteo" element={<Admin><QuickCount /></Admin>} />
          <Route path="/admin/inventario/:productId" element={<Admin><InventoryHistory /></Admin>} />
          <Route path="/admin/proveedores" element={<Admin><SuppliersAdmin /></Admin>} />
          <Route path="/admin/finanzas" element={<Admin><FinanceAdmin /></Admin>} />
          <Route path="/admin/meta-mensual" element={<Admin><MonthlyFinancePlan /></Admin>} />
          <Route path="/admin/caja" element={<RoleRoute role={registerRoles}>{profile => profile.role === 'admin' ? <main className="register-admin"><CashAdmin operatorId={profile.id} /></main> : <Cashier />}</RoleRoute>} />
          <Route path="/admin/gastos" element={<Admin><ExpensesAdmin /></Admin>} />
          <Route path="/admin/facturacion" element={<Admin><BillingAdmin /></Admin>} />
          <Route path="/admin/compras" element={<Admin><PurchasesAdmin /></Admin>} />
          <Route path="/admin/compras/nueva" element={<Admin><PurchaseForm /></Admin>} />
          <Route path="/admin/compras/:id" element={<Admin><PurchaseDetail /></Admin>} />
          <Route path="/admin/reportes" element={<Admin><ReportsAdmin /></Admin>} />
          <Route path="/admin/ganancias" element={<Admin><ProfitsAdmin /></Admin>} />
          <Route path="/admin/reposicion" element={<Admin><RestockAdmin /></Admin>} />
          <Route path="/admin/ventas" element={<Admin><SalesAdmin /></Admin>} />
          <Route path="/admin/logistica" element={<Admin><Dispatch /></Admin>} />
          <Route path="/admin/operacion" element={<Admin><DailyOperations /></Admin>} />
          <Route path="/admin/ventas/nueva" element={<Admin><SaleForm /></Admin>} />
          <Route path="/admin/ventas/:id" element={<Admin><SaleDetail /></Admin>} />
          <Route path="/admin/ventas/:id/editar" element={<Admin><SaleForm /></Admin>} />
          <Route path="/admin/clientes" element={<Admin><CustomersAdmin /></Admin>} />
          <Route path="/admin/clientes/:id" element={<Admin><CustomerDetail /></Admin>} />
          <Route path="/admin/comisiones" element={<Admin><CommissionsAdmin /></Admin>} />
          <Route path="/admin/comisiones/:id" element={<Admin><CommissionBatchDetail /></Admin>} />
          <Route path="/admin/comisiones/:batchId/pagar/:resellerId" element={<Admin><CommissionPaymentForm /></Admin>} />
          <Route path="/admin/comisiones/pagos/:id" element={<Admin><CommissionPaymentDetail /></Admin>} />
          <Route path="/admin/comisiones/pagos" element={<Admin><CommissionPayments /></Admin>} />
          <Route path="/admin/videos" element={<Admin><HelpVideosAdmin /></Admin>} />
          <Route path="/admin/redes" element={<Admin><SocialLinksAdmin /></Admin>} />
          <Route path="/admin/revendedores" element={<Admin><ResellersAdmin /></Admin>} />
          <Route path="/admin/seguridad" element={<Admin><AdminSecurity /></Admin>} />
          <Route path="/admin/maquetas" element={<Admin><DesignReview /></Admin>} />
          <Route path="*" element={<Public><div className="page"><div className="container"><h1>Página no encontrada</h1></div></div></Public>} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}
