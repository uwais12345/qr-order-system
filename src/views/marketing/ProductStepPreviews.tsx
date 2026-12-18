import { QrCodeDisplay } from '../../components/QrCodeDisplay';
import './productStepPreviews.css';

const dishes = [
  ['Royal Dum Biryani', 'Biryani', '₹320'],
  ['Amritsari Paneer', 'Starters', '₹260'],
  ['Peri Peri Mandi', 'Mandi', '₹899'],
  ['Mint Lime Soda', 'Beverages', '₹90'],
];
export function MenuStepPreview() {
  return <div className="product-preview menu-preview">
    <div className="preview-heading">
      <div><strong>Menu Management</strong><span>Menu items</span></div>
      <span className="preview-action">+ Add item</span>
    </div>
    <div className="preview-table">
      <div className="preview-columns"><span>Dish name</span><span>Category</span><span>Price</span></div>
      {dishes.map(([name, category, price]) => <div className="preview-row" key={name}>
        <strong>{name}</strong><span>{category}</span><span>{price}</span>
      </div>)}
    </div>
  </div>;
}
export function TableStepPreview() {
  return <div className="product-preview table-preview">
    <div className="preview-heading"><div><strong>Table Management</strong><span>Table directory</span></div></div>
    <div className="preview-table-layout">
      <div className="preview-table-list">
        <div className="preview-table-label"><span>Table</span><span>Seats</span></div>
        {['T01', 'T02', 'T03'].map(table => <div className="preview-table-row" data-selected={table === 'T01'} key={table}>
          <strong>Table {table}</strong><span>4</span>
        </div>)}
      </div>
      <div className="preview-qr">
        <QrCodeDisplay value="https://buffetqr.app/menu/demo?table=T01" alt="Table T01 QR code" size={88} />
        <strong>Table T01</strong><span>Ordering QR</span>
      </div>
    </div>
  </div>;
}
