/* eslint-disable react-refresh/only-export-components */
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase, errMsg, type Product } from '../lib/supabase'
import ProductForm from './ProductForm'
import { useToast } from './ui'

const OPEN_EVENT = 'stockpilot-open-product'
/** A product changed (edited here, or sold / bought): detail = product ids. */
export const PRODUCTS_CHANGED = 'stockpilot-products-changed'

export function openProduct(id: number) {
  window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: id }))
}
export function productsChanged(ids: number[]) {
  window.dispatchEvent(new CustomEvent(PRODUCTS_CHANGED, { detail: ids }))
}

/** Mounted once (in the layout): opens the product edit form over any page. */
export function ProductHost() {
  const toast = useToast()
  const [editing, setEditing] = useState<Product | null>(null)
  useEffect(() => {
    const h = async (e: Event) => {
      const id = (e as CustomEvent<number>).detail
      const { data, error } = await supabase.from('products').select('*').eq('id', id).single()
      if (error) return toast(errMsg(error), false)
      setEditing(data as Product)
    }
    window.addEventListener(OPEN_EVENT, h)
    return () => window.removeEventListener(OPEN_EVENT, h)
  }, [toast])
  return createPortal(
    <ProductForm
      open={!!editing}
      editing={editing}
      onClose={() => setEditing(null)}
      onSaved={(p) => {
        setEditing(null)
        productsChanged([p.id])
      }}
    />,
    document.body,
  )
}
