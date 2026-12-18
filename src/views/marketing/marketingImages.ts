import menuStep1_480 from './images/menu-step1-480.webp?no-inline';
import menuStep1_960 from './images/menu-step1-960.webp?no-inline';
import menuStep1_1400 from './images/menu-step1-1400.webp?no-inline';
import qrStep2_480 from './images/qr-step2-480.webp?no-inline';
import qrStep2_960 from './images/qr-step2-960.webp?no-inline';
import qrStep2_1400 from './images/qr-step2-1400.webp?no-inline';
import qrcodescan480 from './images/qrcodescan-480.webp?no-inline';
import qrcodescan960 from './images/qrcodescan-960.webp?no-inline';
import qrcodescan1400 from './images/qrcodescan-1400.webp?no-inline';
import kdsStep4_480 from './images/kds-step4-480.webp?no-inline';
import kdsStep4_960 from './images/kds-step4-960.webp?no-inline';
import kdsStep4_1400 from './images/kds-step4-1400.webp?no-inline';
import foodMandi96 from './images/food-mandi-96.webp?no-inline';
import foodMandi192 from './images/food-mandi-192.webp?no-inline';
import foodBiryani96 from './images/food-biryani-96.webp?no-inline';
import foodBiryani192 from './images/food-biryani-192.webp?no-inline';
import foodPaneer96 from './images/food-paneer-96.webp?no-inline';
import foodPaneer192 from './images/food-paneer-192.webp?no-inline';
import restaurantInteriorPhoto640 from './images/restaurant-interior-photo-640.webp?no-inline';
import restaurantInteriorPhoto1280 from './images/restaurant-interior-photo-1280.webp?no-inline';

export const marketingImages = {
  menuStep1: {
    src: menuStep1_480,
    srcSet: `${menuStep1_480} 480w, ${menuStep1_960} 960w, ${menuStep1_1400} 1400w`,
    sizes: "(max-width: 767px) 86vw, (max-width: 1024px) 44vw, 460px",
  },
  qrStep2: {
    src: qrStep2_480,
    srcSet: `${qrStep2_480} 480w, ${qrStep2_960} 960w, ${qrStep2_1400} 1400w`,
    sizes: "(max-width: 767px) 86vw, (max-width: 1024px) 44vw, 460px",
  },
  qrcodescan: {
    src: qrcodescan480,
    srcSet: `${qrcodescan480} 480w, ${qrcodescan960} 960w, ${qrcodescan1400} 1400w`,
    sizes: "(max-width: 767px) 86vw, (max-width: 1024px) 44vw, 460px",
  },
  kdsStep4: {
    src: kdsStep4_480,
    srcSet: `${kdsStep4_480} 480w, ${kdsStep4_960} 960w, ${kdsStep4_1400} 1400w`,
    sizes: "(max-width: 767px) 86vw, (max-width: 1024px) 44vw, 460px",
  },
  foodMandi: {
    src: foodMandi96,
    srcSet: `${foodMandi96} 96w, ${foodMandi192} 192w`,
    sizes: "64px",
  },
  foodBiryani: {
    src: foodBiryani96,
    srcSet: `${foodBiryani96} 96w, ${foodBiryani192} 192w`,
    sizes: "64px",
  },
  foodPaneer: {
    src: foodPaneer96,
    srcSet: `${foodPaneer96} 96w, ${foodPaneer192} 192w`,
    sizes: "64px",
  },
  restaurantInteriorPhoto: {
    src: restaurantInteriorPhoto640,
    srcSet: `${restaurantInteriorPhoto640} 640w, ${restaurantInteriorPhoto1280} 1280w`,
    sizes: "(max-width: 900px) 92vw, (min-width: 1340px) 600px, 48vw",
  },
};
