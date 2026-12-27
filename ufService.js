(function (global) {
  const API_BASE = 'https://mindicador.cl/api/uf';
  const ratesByYear = new Map();
  let currentRatePromise;

  function localDateString(date = new Date()) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  async function fetchJson(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`UF API respondió HTTP ${response.status}`);
    return response.json();
  }

  function getYearRates(year) {
    if (!ratesByYear.has(year)) {
      const request = fetchJson(`${API_BASE}/${year}`)
        .then(data => new Map((data.serie || []).map(item => [item.fecha.slice(0, 10), Number(item.valor)])))
        .catch(error => {
          ratesByYear.delete(year);
          throw error;
        });
      ratesByYear.set(year, request);
    }
    return ratesByYear.get(year);
  }

  function getCurrentRate() {
    if (!currentRatePromise) {
      currentRatePromise = fetchJson(API_BASE)
        .then(data => {
          const value = Number(data.serie?.[0]?.valor);
          if (!Number.isFinite(value) || value <= 0) throw new Error('La API no devolvió un valor UF válido');
          return value;
        })
        .catch(error => {
          currentRatePromise = null;
          throw error;
        });
    }
    return currentRatePromise;
  }

  async function getRateForDate(date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Fecha UF inválida');
    const yearRates = await getYearRates(date.slice(0, 4));
    const exactRate = yearRates.get(date);
    if (Number.isFinite(exactRate) && exactRate > 0) return { value: exactRate, estimated: false };

    if (date > localDateString()) return { value: await getCurrentRate(), estimated: true };
    throw new Error(`No hay un valor UF publicado para ${date}`);
  }

  function readLegacyMetadata(debtId) {
    try {
      const value = localStorage.getItem(`debt_meta_${debtId}`);
      return value ? JSON.parse(value) : null;
    } catch (error) {
      console.error('No se pudo leer la moneda guardada localmente:', error);
      return null;
    }
  }

  async function refreshInstallments(supabaseClient, debts) {
    let updatedInstallments = 0;
    let estimatedInstallments = 0;
    const installmentUpdates = [];
    const debtTotalUpdates = [];

    for (const debt of debts) {
      const legacy = debt.currency === 'CLP' ? readLegacyMetadata(debt.id) : null;
      if (legacy?.currency && legacy.currency !== 'CLP' && Number(legacy.originalAmount) > 0) {
        const currencyData = {
          currency: legacy.currency,
          currency_amount: Number(legacy.originalAmount),
          amount_type: legacy.montoType === 'cuota' ? 'cuota' : 'total',
          exchange_rate: Number(legacy.exchangeRate) || null
        };
        const { error } = await supabaseClient.from('debts').update(currencyData).eq('id', debt.id);
        if (error) throw error;
        Object.assign(debt, currencyData);
        localStorage.removeItem(`debt_meta_${debt.id}`);
      }

      if (debt.currency !== 'UF') continue;
      const installments = debt.installments || [];
      const installmentCount = Number(debt.num_installments);
      if (!installments.length || !Number.isInteger(installmentCount) || installmentCount <= 0 || Number(debt.currency_amount) <= 0) {
        throw new Error(`La deuda "${debt.detail}" no tiene datos válidos para calcular cuotas UF`);
      }
      const amountPerInstallment = debt.amount_type === 'total'
        ? Number(debt.currency_amount) / installmentCount
        : Number(debt.currency_amount);
      if (!Number.isFinite(amountPerInstallment) || amountPerInstallment <= 0) {
        throw new Error(`El monto UF de "${debt.detail}" no es válido`);
      }
      const sign = Number(debt.total_amount) < 0 ? -1 : 1;
      let debtTotal = 0;

      for (const installment of installments) {
        if (installment.paid === true) {
          debtTotal += Number(installment.amount) || 0;
          continue;
        }

        let amountUF = Number(installment.amount_uf);
        if (!Number.isFinite(amountUF) || amountUF <= 0) {
          amountUF = installment.month_number === debt.num_installments - 1 && debt.amount_type === 'total'
            ? Number(debt.currency_amount) - amountPerInstallment * (debt.num_installments - 1)
            : amountPerInstallment;
        }
        const rate = await getRateForDate(installment.due_date);
        const amountCLP = Math.round(amountUF * rate.value) * sign;
        const changes = {
          amount: amountCLP,
          amount_uf: amountUF,
          uf_value: rate.value,
          uf_is_estimate: rate.estimated
        };

        if (
          Number(installment.amount) !== amountCLP ||
          Number(installment.amount_uf) !== amountUF ||
          Number(installment.uf_value) !== rate.value ||
          Boolean(installment.uf_is_estimate) !== rate.estimated
        ) {
          installmentUpdates.push({ installment, changes });
        }
        if (rate.estimated) estimatedInstallments++;
        debtTotal += amountCLP;
      }

      if (Number(debt.total_amount) !== debtTotal) {
        debtTotalUpdates.push({ debt, total: debtTotal });
      }
    }

    for (const { installment, changes } of installmentUpdates) {
      const { error } = await supabaseClient.from('installments').update(changes).eq('id', installment.id);
      if (error) throw error;
      Object.assign(installment, changes);
      updatedInstallments++;
    }

    for (const { debt, total } of debtTotalUpdates) {
      const { error } = await supabaseClient.from('debts').update({ total_amount: total }).eq('id', debt.id);
      if (error) throw error;
      debt.total_amount = total;
    }

    return { updatedInstallments, estimatedInstallments };
  }

  global.orgSabeUF = Object.freeze({ getRateForDate, getCurrentRate, readLegacyMetadata, refreshInstallments });
})(window);
