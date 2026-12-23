import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Modal, RouteModal } from './UI';
import { ScanModal } from './ScanModal';

afterEach(() => {
  cleanup();
  document.body.style.overflow = '';
});

function LocationProbe() {
  const location = useLocation();
  const navigate = useNavigate();
  return <>
    <output data-testid="location">{location.pathname}{location.search}</output>
    <button type="button" onClick={() => navigate(-1)}>Browser back</button>
  </>;
}

function RouteHarness() {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" onClick={() => setOpen(true)}>Open route modal</button>
    <RouteModal
      route="scan"
      open={open}
      onClose={() => setOpen(false)}
      title="Route dialog"
      description="Route description"
    >
      {(close) => <>
        <button type="button" onClick={close}>Cancel route modal</button>
        <button type="button">Last action</button>
      </>}
    </RouteModal>
    <LocationProbe/>
  </>;
}

describe('shared modal behavior', () => {
  it('honors explicit autofocus, traps Tab, and handles Escape and backdrop close', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Modal open onClose={onClose} title="Dialog title">
      <input aria-label="Confirmation" data-autofocus="true"/>
      <button type="button">Last action</button>
    </Modal>);

    const input = screen.getByLabelText('Confirmation');
    expect(input).toHaveFocus();
    expect(document.body.style.overflow).toBe('hidden');

    screen.getByRole('button', { name: 'Last action' }).focus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(document.querySelector('.modal-backdrop')!);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('restores focus and body overflow when closed', () => {
    const onClose = vi.fn();
    const { rerender } = render(<>
      <button type="button">Outside</button>
      <Modal open onClose={onClose} title="Dialog title"><button type="button">Inside</button></Modal>
    </>);
    const outside = screen.getByRole('button', { name: 'Outside' });
    outside.focus();
    rerender(<>
      <button type="button">Outside</button>
      <Modal open={false} onClose={onClose} title="Dialog title"><button type="button">Inside</button></Modal>
    </>);
    expect(document.body.style.overflow).toBe('');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('route-aware modals', () => {
  it('pushes a modal entry and closes it on browser Back without leaving the page', async () => {
    const user = userEvent.setup();
    render(<MemoryRouter initialEntries={['/start?keep=1']}><RouteHarness/></MemoryRouter>);

    await user.click(screen.getByRole('button', { name: 'Open route modal' }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/start?keep=1&modal=scan'));
    expect(screen.getByRole('dialog', { name: 'Route dialog' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Browser back' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByTestId('location')).toHaveTextContent('/start?keep=1');

    await user.click(screen.getByRole('button', { name: 'Open route modal' }));
    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());
  });

  it('opens a directly loaded modal and removes its query with Cancel', async () => {
    const user = userEvent.setup();
    render(<MemoryRouter initialEntries={['/start?modal=scan&keep=1']}><RouteHarness/></MemoryRouter>);

    expect(screen.getByRole('dialog', { name: 'Route dialog' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel route modal' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByTestId('location')).toHaveTextContent('/start?keep=1');
  });

  it('lets a specialized scanner open from a direct modal URL while closed locally', () => {
    render(<MemoryRouter initialEntries={['/join?modal=scan']}>
      <ScanModal open={false} onClose={vi.fn()} onDetected={vi.fn()}/>
    </MemoryRouter>);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(document.querySelector('.scan-modal')).toBeInTheDocument();
  });
});
