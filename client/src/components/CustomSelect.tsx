import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { audio } from '../lib/audio';
import { Icon } from './Icon';
import { useI18n } from '../i18n/useI18n';

export interface SelectOption<T extends string | number> {
  value: T;
  label: string;
  description?: string;
  badge?: string;
  preview?: ReactNode;
  triggerPreview?: ReactNode;
  keywords?: string;
}

interface CustomSelectProps<T extends string | number> {
  id?: string;
  label?: string;
  ariaLabel?: string;
  value: T;
  options: ReadonlyArray<SelectOption<T>>;
  onChange: (value: T) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  menuClassName?: string;
  columns?: 1 | 2;
  searchable?: boolean;
  searchPlaceholder?: string;
  hint?: string;
  renderValue?: (option: SelectOption<T>) => ReactNode;
}

export function CustomSelect<T extends string | number>({
  id,
  label,
  ariaLabel,
  value,
  options,
  onChange,
  placeholder = 'Select an option',
  disabled = false,
  className = '',
  menuClassName = '',
  columns = 1,
  searchable = false,
  searchPlaceholder = 'Filter options…',
  hint,
  renderValue
}: CustomSelectProps<T>) {
  const { t } = useI18n();
  const reactId = useId();
  const triggerId = id ?? `select-${reactId}`;
  const labelId = `select-label-${reactId}`;
  const listboxId = `select-list-${reactId}`;
  const hintId = `select-hint-${reactId}`;

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [placement, setPlacement] = useState<'bottom' | 'top'>('bottom');
  const [align, setAlign] = useState<'left' | 'right'>('left');

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLDivElement | null>>([]);
  const typeaheadRef = useRef({ buffer: '', timer: 0 });

  const selectedOption = useMemo(
    () => options.find((option) => option.value === value),
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    if (!term) return options;
    return options.filter((option) =>
      `${option.label} ${option.description ?? ''} ${option.badge ?? ''} ${option.keywords ?? ''}`
        .toLocaleLowerCase()
        .includes(term)
    );
  }, [options, query]);

  const updatePosition = () => {
    const el = rootRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    setPlacement(spaceBelow < 260 && spaceAbove > spaceBelow ? 'top' : 'bottom');
    const estimatedWidth = columns === 2 ? Math.min(480, window.innerWidth - 32) : Math.max(rect.width, 240);
    setAlign(rect.left + estimatedWidth > window.innerWidth - 12 && rect.right > estimatedWidth ? 'right' : 'left');
  };

  const openMenu = (preferredIndex?: number) => {
    if (disabled) return;
    updatePosition();
    const selectedIdx = options.findIndex((option) => option.value === value);
    setQuery('');
    setActiveIndex(preferredIndex ?? (selectedIdx >= 0 ? selectedIdx : 0));
    setOpen(true);
  };

  const closeMenu = (restoreFocus = false) => {
    setOpen(false);
    setQuery('');
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true });
  };

  const commit = (option: SelectOption<T>) => {
    if (option.value !== value) onChange(option.value);
    audio.play('click');
    closeMenu(true);
  };

  useEffect(() => {
    if (!open) return;
    if (searchable) {
      window.requestAnimationFrame(() => searchRef.current?.focus({ preventScroll: true }));
    }
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) {
        closeMenu(false);
      }
    };
    const onViewportChange = () => updatePosition();
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [open, searchable]);

  useEffect(() => {
    if (!open) return;
    if (activeIndex >= filteredOptions.length) {
      setActiveIndex(Math.max(0, filteredOptions.length - 1));
      return;
    }
    optionRefs.current[activeIndex]?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIndex, filteredOptions.length, open]);

  useEffect(() => () => { window.clearTimeout(typeaheadRef.current.timer); }, []);

  const handleTypeahead = (char: string) => {
    window.clearTimeout(typeaheadRef.current.timer);
    const next = (typeaheadRef.current.buffer + char).toLocaleLowerCase();
    typeaheadRef.current.buffer = next;
    typeaheadRef.current.timer = window.setTimeout(() => { typeaheadRef.current.buffer = ''; }, 550);
    const matchIndex = filteredOptions.findIndex((option) => option.label.toLocaleLowerCase().startsWith(next));
    if (matchIndex >= 0) {
      if (open) setActiveIndex(matchIndex);
      else commit(filteredOptions[matchIndex]);
    }
  };

  const handleNavigationKey = (event: KeyboardEvent) => {
    const count = filteredOptions.length;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeMenu(true);
      return true;
    }
    if (event.key === 'Tab') {
      closeMenu(false);
      return false;
    }
    if (!count) return false;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      const step = columns === 2 && activeIndex + 2 < count ? 2 : 1;
      setActiveIndex((current) => (current + step) % count);
      return true;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      const step = columns === 2 && activeIndex - 2 >= 0 ? 2 : 1;
      setActiveIndex((current) => (current - step + count) % count);
      return true;
    }
    if (columns === 2 && event.key === 'ArrowRight') {
      event.preventDefault();
      setActiveIndex((current) => (current + 1) % count);
      return true;
    }
    if (columns === 2 && event.key === 'ArrowLeft') {
      event.preventDefault();
      setActiveIndex((current) => (current - 1 + count) % count);
      return true;
    }
    if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
      return true;
    }
    if (event.key === 'End') {
      event.preventDefault();
      setActiveIndex(count - 1);
      return true;
    }
    if (event.key === 'Enter' || (event.key === ' ' && !searchable)) {
      event.preventDefault();
      const target = filteredOptions[activeIndex];
      if (target) commit(target);
      return true;
    }
    return false;
  };

  const onTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (!open) {
      if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openMenu();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        openMenu(Math.max(0, options.length - 1));
      } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        handleTypeahead(event.key);
      }
      return;
    }
    if (!handleNavigationKey(event) && !searchable && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      handleTypeahead(event.key);
    }
  };

  const onSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') return;
    handleNavigationKey(event);
  };

  const activeOptionId = open && filteredOptions[activeIndex] ? `${listboxId}-opt-${activeIndex}` : undefined;

  return (
    <div className={`custom-select-field ${className}`}>
      {label && (
        <label id={labelId} htmlFor={triggerId} className="custom-select-label">
          {label}
        </label>
      )}
      <div
        ref={rootRef}
        className={`custom-select ${open ? 'is-open' : ''} ${disabled ? 'is-disabled' : ''}`}
      >
        <button
          ref={triggerRef}
          id={triggerId}
          type="button"
          role="combobox"
          disabled={disabled}
          className="custom-select-trigger"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-labelledby={label ? labelId : undefined}
          aria-label={!label ? ariaLabel : undefined}
          aria-describedby={hint ? hintId : undefined}
          aria-activedescendant={activeOptionId}
          onClick={() => (open ? closeMenu(false) : openMenu())}
          onKeyDown={onTriggerKeyDown}
        >
          <span className="custom-select-value">
            {selectedOption ? (
              renderValue ? (
                renderValue(selectedOption)
              ) : (
                <>
                  {(selectedOption.triggerPreview ?? selectedOption.preview) && (
                    <span className="custom-select-trigger-preview" aria-hidden="true">
                      {selectedOption.triggerPreview ?? selectedOption.preview}
                    </span>
                  )}
                  <span className="custom-select-value-text">{selectedOption.label}</span>
                  {selectedOption.badge && <span className="custom-select-badge">{selectedOption.badge}</span>}
                </>
              )
            ) : (
              <span className="custom-select-placeholder">{placeholder}</span>
            )}
          </span>
          <span className="custom-select-caret" aria-hidden="true">
            <Icon name="chevron" size={16} />
          </span>
        </button>

        {open && (
          <div
            className={`custom-select-menu ${columns === 2 ? 'custom-select-menu-grid' : ''} custom-select-placement-${placement} custom-select-align-${align} ${menuClassName}`}
          >
            {searchable && (
              <div className="custom-select-search">
                <Icon name="search" size={15} />
                <input
                  ref={searchRef}
                  type="text"
                  value={query}
                  onChange={(event) => { setQuery(event.target.value); setActiveIndex(0); }}
                  onKeyDown={onSearchKeyDown}
                  placeholder={searchPlaceholder}
                  aria-label={searchPlaceholder}
                  aria-controls={listboxId}
                  aria-activedescendant={activeOptionId}
                />
                {query && (
                  <button
                    type="button"
                    className="custom-select-search-clear"
                    onClick={() => { setQuery(''); setActiveIndex(0); searchRef.current?.focus(); }}
                    aria-label={t('Clear filter')}
                  >
                    <Icon name="close" size={14} />
                  </button>
                )}
              </div>
            )}
            <div
              id={listboxId}
              role="listbox"
              aria-labelledby={label ? labelId : undefined}
              aria-label={!label ? ariaLabel : undefined}
              className={`custom-select-list ${columns === 2 ? 'custom-select-list-grid' : ''}`}
            >
              {filteredOptions.length ? (
                filteredOptions.map((option, index) => {
                  const isSelected = option.value === value;
                  const isActive = index === activeIndex;
                  return (
                    <div
                      key={String(option.value)}
                      ref={(node) => { optionRefs.current[index] = node; }}
                      id={`${listboxId}-opt-${index}`}
                      role="option"
                      aria-selected={isSelected}
                      className={`custom-select-option ${isSelected ? 'is-selected' : ''} ${isActive ? 'is-active' : ''} ${option.description || option.preview ? 'is-rich' : ''}`}
                      onMouseEnter={() => setActiveIndex(index)}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => commit(option)}
                    >
                      {option.preview && (
                        <span className="custom-select-option-preview" aria-hidden="true">
                          {option.preview}
                        </span>
                      )}
                      <span className="custom-select-option-body">
                        <span className="custom-select-option-head">
                          <span className="custom-select-option-label">{option.label}</span>
                          {option.badge && <span className="custom-select-badge">{option.badge}</span>}
                        </span>
                        {option.description && (
                          <span className="custom-select-option-desc">{option.description}</span>
                        )}
                      </span>
                      <span className="custom-select-check" aria-hidden="true">
                        {isSelected && <Icon name="check" size={15} strokeWidth={2.4} />}
                      </span>
                    </div>
                  );
                })
              ) : (
                <div className="custom-select-empty">{t('No matching options.')}</div>
              )}
            </div>
          </div>
        )}
      </div>
      {hint && <span id={hintId} className="field-hint">{hint}</span>}
    </div>
  );
}
