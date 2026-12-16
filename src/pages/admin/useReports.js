import { useEffect, useState } from 'react'
import { getBusinessReport } from '../../lib/adminBusinessApi'
import { getCashDetail, getReportPhotos, getSalesDetail, openingBalance } from '../../lib/reportDetailApi'
import { comparisonRange, reportSummary, withRunningBalance } from '../../lib/reportModel'
import { shiftDate } from '../../lib/operationDates'

export function useReports(filter, cashVisible) {
  const [result,setReport] = useState({})
  const [funds,setFunds] = useState({})
  const [priorFunds,setPriorFunds] = useState({})
  const report = result.filter === filter ? result : {}
  useEffect(()=>{
    let stale = false
    const merge = patch => {
      if (!stale) setReport(current=>current.filter===filter ? {...current,...patch} : current)
    }
    getBusinessReport(filter).then(result=>{
      if (stale) return
      const data = reportSummary(result)
      // Replace the whole snapshot in one update, including the period it belongs to.
      setReport({filter,data})
      getReportPhotos(data.products).then(photos=>merge({photos})).catch(()=>{})
      getSalesDetail(data).then(sales=>merge({sales})).catch(()=>merge({sales:null}))
      const range = comparisonRange(data)
      getBusinessReport({...range,details:false}).then(before=>{
        if (stale) return
        if (before.date_from !== range.from || before.date_to !== range.to) {
          merge({previous:null,prior:null})
          return
        }
        const previous = reportSummary(before)
        merge({previous})
        getSalesDetail(previous,true).then(prior=>merge({prior})).catch(()=>merge({prior:null}))
      }).catch(()=>merge({previous:null,prior:null}))
    }).catch(err=>{
      if (!stale) setReport({filter,error:err.message || 'No se pudo cargar el reporte.'})
    })
    return ()=>{ stale=true }
  },[filter])

  const {data,previous} = report
  // Fetch ledger records only after the administrator opens the cash tab.
  useEffect(()=>{
    if (!data || !cashVisible || funds.data===data) return
    let stale = false
    Promise.all([
      getCashDetail(data).catch(()=>null),
      openingBalance(data.date_from).catch(()=>null),
      openingBalance(shiftDate(data.date_to,1)).catch(()=>null)
    ]).then(([cash,opening,closing])=>{
      if (!stale) setFunds({data,cash:withRunningBalance(cash,opening,closing),opening,closing})
    })
    return ()=>{ stale=true }
  },[data,cashVisible,funds.data])

  useEffect(()=>{
    if (!previous || !cashVisible || priorFunds.previous===previous) return
    let stale = false
    Promise.all([
      getCashDetail(previous,true).catch(()=>null),
      openingBalance(previous.date_from).catch(()=>null)
    ]).then(([priorCash,priorOpening])=>{
      if (!stale) setPriorFunds({previous,priorCash,priorOpening})
    })
    return ()=>{ stale=true }
  },[previous,cashVisible,priorFunds.previous])

  return {...report, funds:{
    ...(funds.data===data ? funds : {}),
    ...(priorFunds.previous===previous ? priorFunds : {})
  }}
}
