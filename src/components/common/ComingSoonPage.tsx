import { ConstructionIcon } from 'lucide-react';
import { PageHeader } from './PageHeader';
import { Button } from './Button';

interface ComingSoonPageProps {
  title: string;
  description: string;
  availableInstead?: { label: string; onClick: () => void }[];
}

export function ComingSoonPage({ title, description, availableInstead = [] }: ComingSoonPageProps) {
  return (
    <div className="space-y-6">
      <PageHeader title={title} description={description} />
      <section className="rounded-xl border border-amber-200 bg-amber-50 p-6 sm:p-8">
        <div className="flex items-start gap-4">
          <span className="rounded-full bg-white p-3 border border-amber-200">
            <ConstructionIcon className="w-6 h-6 text-amber-700" aria-hidden="true" />
          </span>
          <div className="space-y-3 min-w-0">
            <h2 className="text-lg font-semibold text-gray-900">Not available in this release</h2>
            <p className="text-sm text-gray-700">
              This module is reserved for a future API-backed release. Navigation stays visible so teams can plan adoption,
              but no actions here create live records, payments, or compliance filings.
            </p>
            {availableInstead.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-2">
                {availableInstead.map((item) => (
                  <Button key={item.label} variant="secondary" onClick={item.onClick}>
                    {item.label}
                  </Button>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
