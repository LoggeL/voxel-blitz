import * as THREE from '../../vendor/three.module.js';

// A small articulated stand-in for an unavailable glTF or a DOM-free rig.
// Keep the socket, aperture, cartridge and sight aligned to the asset model.
export function buildFallback({ kit, groups, mechanism, dial, lod }) {
  const { box, cylZ } = kit;
  const { body, trigger, mag } = groups;
  const { rotor, latch, leftFork, rightFork, cells, emitters } = mechanism;
  const graphite = 0x30363b, bone = 0xe9dfc9, orange = 0xfa5921, alloy = 0x7d8590, rubber = 0x161b1f;
  const field = new THREE.MeshStandardMaterial({ color: 0x30bcc6, emissive: 0x43f2ff, roughness: .23 });
  emitters.push(field);
  const cellLight = field.clone();
  const segments = lod === 'world' ? 12 : 28;
  function plate(parent, width, x, contour, color) {
    const shape = new THREE.Shape(contour.map(([u, v]) => new THREE.Vector2(u, v)));
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: true,
      bevelSize: .002, bevelThickness: .002, bevelSegments: 1 });
    geometry.translate(0, 0, -width / 2);
    geometry.rotateY(Math.PI / 2);
    const mesh = new THREE.Mesh(geometry, kit.mat(color, .47, .24));
    mesh.position.x = x;
    parent.add(mesh);
  }
  plate(body, .088, 0, [[-.084,.019],[-.054,.097],[.01,.115],[.146,.102],[.334,.104],
    [.425,.091],[.438,.019],[.298,-.011],[.136,-.019],[.055,-.008]], graphite);
  plate(body, .097, 0, [[-.078,.045],[-.051,.095],[.003,.117],[.092,.113],[.050,.078],
    [.008,.064],[-.002,.015],[-.068,.011]], bone);
  plate(body, .04, 0, [[.065,.001],[.117,-.003],[.088,-.138],[.036,-.129]], rubber);
  plate(body, .059, 0, [[.312,.023],[.411,.035],[.4,-.038],[.326,-.034]], rubber);
  box(trigger, .012,.035,.012, 0,-.015,.002, orange, { rx: -.2 });
  box(body,.02,.012,.088,0,-.065,-.127,graphite);
  box(body,.106,.094,.110,0,.061,-.352,bone);
  box(body,.099,.015,.130,0,.013,-.356,orange);
  for (const side of [-1, 1]) {
    const fork = side < 0 ? leftFork : rightFork;
    cylZ(body,.059,.022,side*.052,.063,-.243,alloy,{seg:segments}).rotation.y = Math.PI / 2;
    cylZ(rotor,.05,.009,side*.067,0,0,rubber,{seg:segments}).rotation.y = Math.PI / 2;
    for (let i = 0; i < 8; i++) {
      const t = i * Math.PI / 4;
      box(rotor,.008,.01,.036,side*.073,-.03*Math.sin(t),.03*Math.cos(t),i ? alloy : orange,{rx:t+.27});
    }
    cylZ(rotor,.015,.013,side*.074,0,0,orange,{seg:8}).rotation.y = Math.PI / 2;
    box(body,.065,.09,.08,side*.059,.063,-.43,graphite);
    box(fork,.041,.045,.134,side*.028,.035,-.046,alloy,{rx:.67,ry:-side*.41});
    const pad = new THREE.Group();
    pad.position.y = .075;
    pad.scale.y = .78;
    fork.add(pad);
    plate(pad,.047,side*.056, [[.05,-.027],[.08,-.043],[.195,-.039],[.214,-.022],
      [.214,.025],[.175,.047],[.08,.04],[.05,.011]], graphite);
    plate(pad,.019,side*.075, [[.056,-.011],[.084,-.031],[.172,-.031],[.196,.009],
      [.146,.036],[.089,.032]], bone);
    box(pad,.063,.065,.033,side*.057,0,-.186,orange);
    box(pad,.007,.046,.128,side*.028,0,-.12,0,{mat:field});
    box(pad,.011,.008,.096,side*.044,.042,-.11,0,{mat:field});
  }
  box(mag,.09,.097,.128,0,-.062,-.229,rubber);
  box(mag,.097,.02,.134,0,-.11,-.229,orange);
  box(latch,.015,.017,.068,0,0,-.024,orange);
  for (const cell of cells) {
    box(mag,.092,.057,.015,0,cell.position.y,cell.position.z,alloy);
    box(cell,.094,.035,.009,0,0,0,0,{mat:cellLight});
  }
  cylZ(dial,.033,.049,0,0,-.026,graphite,{seg:segments});
  cylZ(dial,.027,.003,0,0,-.003,rubber,{seg:segments});
  for (let i = 0; i <= 12; i++) {
    const angle = 2.09 - 4.18 * i / 12;
    box(dial,.0018,.005,.001,-.022*Math.sin(angle),.022*Math.cos(angle),0,i >= 10 ? orange : bone,{rz:angle});
  }
  box(mechanism.needle,.002,.023,.001,-.0087,-.005,.002,orange,{rz:2.09});
  cylZ(dial,.004,.005,0,0,.002,alloy,{seg:10});
}
