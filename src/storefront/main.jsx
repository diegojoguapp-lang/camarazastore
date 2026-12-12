import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { StorefrontApp } from './StorefrontApp'
import '@fontsource-variable/dm-sans/index.css'
import './storefront.css'
import './shop.css'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <StorefrontApp />
    </BrowserRouter>
  </React.StrictMode>
)
