DROP POLICY IF EXISTS "Users can insert installments" ON public.installments;
DROP POLICY IF EXISTS "Users can view their own installments" ON public.installments;
DROP POLICY IF EXISTS "Users can delete their own installments" ON public.installments;
DROP POLICY IF EXISTS "Users can update their own installments" ON public.installments;

CREATE POLICY "Users can manage installments for their own debts"
ON public.installments
FOR ALL
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.debts AS debt
    WHERE debt.id = installments.debt_id
      AND debt.user_id = (SELECT auth.uid())
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1
    FROM public.debts AS debt
    WHERE debt.id = installments.debt_id
      AND debt.user_id = (SELECT auth.uid())
  )
);
