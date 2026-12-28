import { useQuery } from '@tanstack/react-query';
import { useSearch } from '@tanstack/react-router';
import { catalogQuery } from '../../lib/catalog.ts';
import { Failed, Loading } from '../../ui/index.ts';
import { NotesTab } from './notes-tab.tsx';
import { OptionsTab } from './options-tab.tsx';
import { ProductsTab } from './products-tab.tsx';
import { StationsTab } from './stations-tab.tsx';
import { CatalogHeader, tabOf } from './tabs.tsx';

const VIEWS = { products: ProductsTab, options: OptionsTab, stations: StationsTab, notes: NotesTab };
export default function CatalogPage() {
  const { data, error, refetch } = useQuery(catalogQuery);
  const View = VIEWS[tabOf(useSearch({ strict: false }))];
  return (
    <>
      <CatalogHeader />
      {data ? <View c={data} /> : error ? <Failed error={error} onRetry={() => void refetch()} /> : <Loading />}
    </>
  );
}
