import { imageUrl } from '../api.ts';
import { LANGUAGES } from '../i18n.ts';
import { useModel } from '../model.ts';
import { Icon } from '../parts/icons.tsx';

/** Bütün temalarda aynı parçalar; düzeni ve süsü temanın CSS'i verir. */
export function Header({ onLanguage }: { onLanguage: (code: string) => void }) {
  const { menu, table, lang, t, open } = useModel();
  const c = menu.config;
  const cover = c.showImages && c.cover;
  return (
    <header className="head" data-cover={cover ? '' : undefined} data-logo={c.logo ? '' : undefined}>
      <div className="tools">
        {table ? <span className="tool table-name">{t('table', { name: table.name })}</span> : null}
        {table?.wifi ? <button type="button" className="tool" onClick={() => open({ kind: 'info' })}><Icon name="wifi" size={18} />{t('wifi')}</button> : null}
        <label className="tool lang"><span className="sr">{t('language')}</span><select value={lang} onChange={(e) => onLanguage(e.target.value)}>{LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</select><Icon name="down" size={14} /></label>
      </div>
      {cover ? <img className="cover" src={imageUrl(cover, 900)} alt="" width="16" height="9" /> : null}
      <div className="brand">
        {c.logo ? <img className="logo" src={imageUrl(c.logo, 200)} alt="" width="96" height="96" /> : null}
        <h1 className="venue">{c.name}</h1>
        {c.welcome ? <p className="welcome">{c.welcome}</p> : null}
      </div>
      <span className="ornament" aria-hidden="true" />
    </header>
  );
}
