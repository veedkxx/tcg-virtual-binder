import { useState } from 'react'
import { Plus } from 'lucide-react'
import { DEFAULT_CONDITION, type Condition, type Variant } from '../../shared/copies'
import type { Language } from '../../shared/languages'
import type { CardDetail } from '../../shared/schemas'
import { ConditionSelect, CopyLanguageSelect, VariantPicker } from '@/components/CopyControls'
import { QuantityStepper } from '@/components/QuantityStepper'
import { Button } from '@/components/ui/button'
import { useAddToCollection } from '@/hooks/useCollection'
import { useUiStore } from '@/store/ui'

/** Escolhe versão, idioma, condição e quantidade e adiciona a carta à coleção. */
export function AddCopyForm({
  card,
  title,
  disabled,
  onAdded,
}: {
  card: CardDetail
  title?: string
  disabled?: boolean
  onAdded?: () => void
}) {
  const add = useAddToCollection()
  const pendingQuantity = useUiStore((s) => s.pendingQuantity)
  const setPendingQuantity = useUiStore((s) => s.setPendingQuantity)
  const [variant, setVariant] = useState<Variant>(card.variants[0]!)
  const [condition, setCondition] = useState<Condition>(DEFAULT_CONDITION)
  // Dá para registrar a carta em outro idioma (mesmo id de carta nos idiomas europeus).
  const [language, setLanguage] = useState<Language>(card.language)

  return (
    <div className="space-y-3">
      {title && <p className="text-sm font-medium">{title}</p>}
      {card.variants.length > 1 && (
        <VariantPicker options={card.variants} value={variant} onChange={setVariant} />
      )}
      <div className="flex flex-wrap items-center gap-3">
        <CopyLanguageSelect value={language} onChange={setLanguage} />
        <ConditionSelect value={condition} onChange={setCondition} />
        <QuantityStepper value={pendingQuantity} onChange={setPendingQuantity} />
        <Button
          disabled={add.isPending || disabled}
          onClick={() =>
            add.mutate(
              { cardId: card.id, quantity: pendingQuantity, variant, condition, language },
              {
                onSuccess: () => {
                  setPendingQuantity(1)
                  onAdded?.()
                },
              },
            )
          }
        >
          <Plus /> Adicionar à coleção
        </Button>
      </div>
    </div>
  )
}
