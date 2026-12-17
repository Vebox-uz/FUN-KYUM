import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CustomSelect, type SelectOption } from './CustomSelect';

afterEach(() => {
  cleanup();
});

const options: SelectOption<string>[] = [
  { value: 'orbit', label: 'Orbit', description: 'Solar system', preview: <span data-testid="swatch-orbit" /> },
  { value: 'sunset', label: 'Sunset', description: 'Layered evening sun', preview: <span data-testid="swatch-sunset" /> },
  { value: 'blueprint', label: 'Blueprint', description: 'Grid lines', preview: <span data-testid="swatch-blueprint" /> }
];

describe('CustomSelect', () => {
  it('opens on click, displays option previews, selects a value, and closes', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<CustomSelect label="Room theme" value="orbit" options={options} onChange={onChange} />);

    const trigger = screen.getByRole('combobox', { name: 'Room theme' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('swatch-sunset')).toBeInTheDocument();
    expect(screen.getByText('Layered evening sun')).toBeInTheDocument();

    await user.click(screen.getByRole('option', { name: /Sunset/ }));
    expect(onChange).toHaveBeenCalledWith('sunset');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveFocus();
  });

  it('supports keyboard navigation and Escape dismissal', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<CustomSelect label="Room theme" value="orbit" options={options} onChange={onChange} />);

    const trigger = screen.getByRole('combobox', { name: 'Room theme' });
    trigger.focus();
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    expect(onChange).toHaveBeenCalledWith('sunset');

    await user.keyboard('{Enter}{Escape}');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveFocus();
  });

  it('filters options when searchable is enabled', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<CustomSelect label="Room theme" value="orbit" options={options} onChange={onChange} searchable searchPlaceholder="Find theme" />);

    await user.click(screen.getByRole('combobox', { name: 'Room theme' }));
    const search = screen.getByRole('textbox', { name: 'Find theme' });
    await user.type(search, 'grid');
    expect(screen.getAllByRole('option')).toHaveLength(1);
    expect(screen.getByRole('option', { name: /Blueprint/ })).toBeInTheDocument();

    await user.clear(search);
    await user.type(search, 'zzz');
    expect(screen.getByText('No matching options.')).toBeInTheDocument();
  });
});
